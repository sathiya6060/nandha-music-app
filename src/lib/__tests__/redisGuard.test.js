// Area C-ADMIN fix pass (28 Nov 2026): redisGuard budget counting,
// circuit breaker (open / half-open), priority shedding, write-proxy
// gating. Follows the redis-agent-skills guidance: the guard is the
// account-wide safety net (a quota 429 is seen by every device), the
// per-device localStorage counter is only a local ceiling, and writes
// never go direct from the browser — they go through the redis-cache
// Edge Function (write proxy), gated on isRedisConfigured.
//
// The module is re-imported fresh per test (vi.resetModules) so the
// circuit breaker, memory cache and budget counter start clean. The
// config mock reads a hoisted mutable state, so each test can choose
// "configured" vs "unconfigured" before importing.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { mockState, invokeCalls, lsStore } = vi.hoisted(() => {
  const mockState = {
    configured: true,
    budget: 100,
    url: 'https://example.upstash.io',
    token: 'read-only-token',
    // PR #19: the signed-in session the guard must forward as the
    // Authorization header on write-proxy calls. null = guest.
    session: { access_token: 'session-jwt-token', user: { id: 'admin-1' } },
    sessionError: false,
    invokeError: null,
    invokeThrow: false,
    invokeData: { ok: true },
  }
  const invokeCalls = []
  const lsStore = new Map()
  return { mockState, invokeCalls, lsStore }
})

vi.mock('../config.js', () => {
  // Getters (not plain values): vi.resetModules() does NOT re-run a
  // vi.mock factory, so the mocked exports must read the CURRENT
  // mockState on every access — otherwise toggling `configured`
  // per test would have no effect.
  const config = {}
  Object.defineProperties(config, {
    upstashRedisUrl: { get: () => (mockState.configured ? mockState.url : '') },
    upstashRedisToken: { get: () => (mockState.configured ? mockState.token : '') },
    redisMonthlyBudget: { get: () => mockState.budget },
  })
  const mocked = {}
  Object.defineProperties(mocked, {
    config: { get: () => config },
    isRedisConfigured: { get: () => mockState.configured },
  })
  return mocked
})

const reportCalls = []
vi.mock('../monitoring.js', () => ({
  reportError: (...args) => { reportCalls.push(args) },
}))

const apiErrorCalls = []
vi.mock('../posthog.js', () => ({
  captureApiError: (...args) => { apiErrorCalls.push(args) },
}))

vi.mock('../supabase.js', () => ({
  supabase: {
    auth: {
      getSession: async () => {
        if (mockState.sessionError) throw new Error('session read failed')
        return { data: { session: mockState.session } }
      },
    },
    from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { role: 'admin' } }),
          }),
        }),
      }),
      functions: {
      invoke: async (...args) => {
        invokeCalls.push(args)
        if (mockState.invokeThrow) throw new Error('invoke network down')
        if (mockState.invokeError) return { data: null, error: mockState.invokeError }
        return { data: mockState.invokeData, error: null }
      },
    },
  },
}))

function budgetKey() {
  const d = new Date()
  return `nandha-redis-budget:${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function setUsed(n) {
  lsStore.set(budgetKey(), String(n))
}

function readUsed() {
  return Number.parseInt(lsStore.get(budgetKey()) ?? '0', 10)
}

function missResponse() {
  return { status: 200, ok: true, json: async () => ({ result: null }) }
}

let fetchMock
let guard
let now

async function loadGuard() {
  vi.resetModules()
  guard = await import('../redisGuard.js')
  return guard
}

beforeEach(() => {
  mockState.configured = true
  mockState.budget = 100
  mockState.session = { access_token: 'session-jwt-token', user: { id: 'admin-1' } }
  mockState.sessionError = false
  mockState.invokeError = null
  mockState.invokeThrow = false
  mockState.invokeData = { ok: true }
  reportCalls.length = 0
  apiErrorCalls.length = 0
  invokeCalls.length = 0
  lsStore.clear()
  fetchMock = vi.fn(async () => missResponse())
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('localStorage', {
    getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
    setItem: (k, v) => lsStore.set(k, String(v)),
    removeItem: (k) => lsStore.delete(k),
    clear: () => lsStore.clear(),
    get length() {
      return lsStore.size
    },
    key: (i) => [...lsStore.keys()][i] ?? null,
  })
  now = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  // Silence the one-time read-only-token console warning.
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('budget counting', () => {
  it('counts the Redis GET (and the fire-and-forget SET) against the monthly budget', async () => {
    await loadGuard()
    const value = await guard.cachedFetch('home', async () => ({ tracks: [] }), {
      priority: 'high',
    })
    expect(value).toEqual({ tracks: [] })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // The SET via the write proxy is fire-and-forget — let it run.
    await new Promise((r) => setTimeout(r, 0))
    // 1 GET + 1 SET = 2 commands counted for this device.
    expect(readUsed()).toBe(2)
    expect(guard.getRedisGuardStatus().used).toBe(2)
    expect(guard.getRedisGuardStatus().pctUsed).toBe(2)
  })

  it('skips Redis entirely once the per-device budget is exhausted', async () => {
    setUsed(100)
    await loadGuard()
    const value = await guard.cachedFetch('home', async () => 'from-loader', {
      priority: 'high',
    })
    expect(value).toBe('from-loader')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(guard.getRedisGuardStatus().enabled).toBe(false)
  })
})

describe('priority shedding (70% of budget)', () => {
  it('sheds low-priority keys past 70% but still serves high-priority keys', async () => {
    setUsed(70)
    await loadGuard()
    const low = await guard.cachedFetch('low-key', async () => 'low-value', {
      priority: 'low',
    })
    expect(low).toBe('low-value')
    expect(fetchMock).not.toHaveBeenCalled()

    const high = await guard.cachedFetch('high-key', async () => 'high-value', {
      priority: 'high',
    })
    expect(high).toBe('high-value')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('does not shed low-priority keys below 70%', async () => {
    setUsed(69)
    await loadGuard()
    await guard.cachedFetch('low-key', async () => 'low-value', { priority: 'low' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('circuit breaker', () => {
  it('opens after 3 consecutive failures and stops calling Redis', async () => {
    fetchMock = vi.fn(async () => {
      throw new Error('network down')
    })
    vi.stubGlobal('fetch', fetchMock)
    await loadGuard()
    // Three distinct keys (a loader hit is cached per key, so the
    // same key would never reach Redis twice).
    for (const key of ['k1', 'k2', 'k3']) {
      const v = await guard.cachedFetch(key, async () => `loaded-${key}`)
      expect(v).toBe(`loaded-${key}`)
    }
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(guard.getRedisGuardStatus().circuit).toBe('open')

    const v4 = await guard.cachedFetch('k4', async () => 'loaded-k4')
    expect(v4).toBe('loaded-k4')
    // Circuit open: no 4th Redis call, the loader serves it.
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('opens immediately on a quota (429) error — the account-wide signal', async () => {
    fetchMock = vi.fn(async () => ({ status: 429, ok: false, json: async () => ({}) }))
    vi.stubGlobal('fetch', fetchMock)
    await loadGuard()
    const v = await guard.cachedFetch('k1', async () => 'loaded-k1')
    expect(v).toBe('loaded-k1')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(guard.getRedisGuardStatus().circuit).toBe('open')

    await guard.cachedFetch('k2', async () => 'loaded-k2')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('half-opens after 5 minutes and closes on a successful probe', async () => {
    fetchMock = vi.fn(async () => {
      throw new Error('network down')
    })
    vi.stubGlobal('fetch', fetchMock)
    await loadGuard()
    for (const key of ['k1', 'k2', 'k3']) {
      await guard.cachedFetch(key, async () => `loaded-${key}`)
    }
    expect(guard.getRedisGuardStatus().circuit).toBe('open')

    // Still open just before the 5-minute window ends.
    now += 5 * 60 * 1000 - 1
    await guard.cachedFetch('k4', async () => 'loaded-k4')
    expect(fetchMock).toHaveBeenCalledTimes(3)

    // Past the window: one probe call is allowed, and a success
    // closes the circuit again.
    now += 2
    fetchMock = vi.fn(async () => missResponse())
    vi.stubGlobal('fetch', fetchMock)
    const v = await guard.cachedFetch('k5', async () => 'loaded-k5')
    expect(v).toBe('loaded-k5')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(guard.getRedisGuardStatus().circuit).toBe('closed')

    // The next key goes through Redis normally again.
    await guard.cachedFetch('k6', async () => 'loaded-k6')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('write proxy gating', () => {
  it('does not call the Edge Function when Redis is unconfigured', async () => {
    mockState.configured = false
    await loadGuard()
    const ok = await guard.redisDelViaProxy('home')
    expect(ok).toBe(false)
    expect(invokeCalls).toHaveLength(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('calls the write proxy (never Upstash directly) when configured', async () => {
    await loadGuard()
    const ok = await guard.redisDelViaProxy('home')
    expect(ok).toBe(true)
    expect(invokeCalls).toHaveLength(1)
    expect(invokeCalls[0][0]).toBe('redis-cache')
    expect(invokeCalls[0][1].body.op).toBe('del')
    expect(invokeCalls[0][1].body.keys).toEqual(['nandha:nandha-cache-v2:home'])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('cachedFetch with Redis unconfigured serves the loader and never fetches', async () => {
    mockState.configured = false
    await loadGuard()
    const v = await guard.cachedFetch('home', async () => 'from-loader', { priority: 'high' })
    expect(v).toBe('from-loader')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(guard.getRedisGuardStatus().redisConfigured).toBe(false)
  })
})

describe('write proxy auth (PR #19)', () => {
  it('sends the signed-in user JWT as Authorization on DEL', async () => {
    await loadGuard()
    const ok = await guard.redisDelViaProxy('home')
    expect(ok).toBe(true)
    expect(invokeCalls).toHaveLength(1)
    expect(invokeCalls[0][0]).toBe('redis-cache')
    expect(invokeCalls[0][1].headers).toEqual({
      Authorization: 'Bearer session-jwt-token',
    })
  })

  it('sends the signed-in user JWT as Authorization on the fire-and-forget SET', async () => {
    await loadGuard()
    await guard.cachedFetch('home', async () => ({ tracks: [] }), { priority: 'high' })
    // The SET is fire-and-forget — let it run.
    await new Promise((r) => setTimeout(r, 0))
    expect(invokeCalls).toHaveLength(1)
    expect(invokeCalls[0][1].body.op).toBe('set')
    expect(invokeCalls[0][1].headers).toEqual({
      Authorization: 'Bearer session-jwt-token',
    })
  })

  it('guest (no session) never calls the write proxy (no expected 401 console error)', async () => {
    mockState.session = null
    await loadGuard()
    const ok = await guard.redisDelViaProxy('home')
    expect(ok).toBe(false)
    expect(invokeCalls).toHaveLength(0)
    expect(readUsed()).toBe(0)
  })

  it('a 401 from the function fails closed and Home still loads from the loader', async () => {
    mockState.invokeError = new Error('FunctionsHttpError: 401')
    await loadGuard()
    const ok = await guard.redisDelViaProxy('home')
    expect(ok).toBe(false)
    // The failed write never throws into the UI: cachedFetch still
    // returns the loader value.
    const v = await guard.cachedFetch('home', async () => 'from-loader', {
      priority: 'high',
    })
    expect(v).toBe('from-loader')
  })

  it('a session-read failure fails closed without invoking or throwing', async () => {
    mockState.sessionError = true
    await loadGuard()
    const ok = await guard.redisDelViaProxy('home')
    expect(ok).toBe(false)
    expect(invokeCalls).toHaveLength(0)
  })
})

describe('redis failure is never silent (16 Dec 2026)', () => {
  it('reports 401 to monitoring once, fallback still serves', async () => {
    reportCalls.length = 0
    fetchMock = vi.fn(async () => ({ status: 401, ok: false, json: async () => ({}) }))
    vi.stubGlobal('fetch', fetchMock)
    await loadGuard()
    const v = await guard.cachedFetch('home', async () => 'from-loader', { priority: 'high' })
    expect(v).toBe('from-loader')
    expect(reportCalls.length).toBe(1)
    expect(reportCalls[0][1].source).toBe('redis')
  })
})

describe('redis-cache write 400 is never silent (16 Dec 2026 20:16 IST)', () => {
  it('write-proxy failure captures api_error with status + op only', async () => {
    apiErrorCalls.length = 0
    mockState.invokeError = { context: { status: 400 } }
    await loadGuard()
    const ok = await guard.redisDelViaProxy('home')
    expect(ok).toBe(false)
    expect(apiErrorCalls).toEqual([['redis-cache', 400, 'del']])
  })

  it('client payload contract: every mapTrack field is in the Edge TRACK_FIELDS allowlist', async () => {
    // Root cause of the live 400: v1.2.31 added coverSmall to
    // mapTrack, the Edge allowlist never learned it, and
    // validHomeValue rejected every signed-in Home SET. Any new
    // mapper field must be added to the Edge function in the
    // same change or this test fails.
    const { readFileSync } = await import('node:fs')
    const { fileURLToPath } = await import('node:url')
    const path = (await import('node:path')).default
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
    const edge = readFileSync(path.join(root, 'supabase/functions/redis-cache/index.ts'), 'utf8')
    const block = edge.match(/const TRACK_FIELDS = new Set\(\[([\s\S]*?)\]\)/)[1]
    const allowed = new Set([...block.matchAll(/"([A-Za-z0-9_]+)"/g)].map((m) => m[1]))
    const { mapTrack, stripPrivateTrackFields } = await import('../catalog/catalogMappers.js')
    const [track] = stripPrivateTrackFields([mapTrack({
      id: '00000000-0000-4000-8000-000000000001', slug: 'x', title_en: 'X',
      cover_url: 'https://example.supabase.co/storage/v1/object/public/covers/x-v2.webp',
    })])
    const missing = Object.keys(track).filter((k) => !allowed.has(k))
    expect(missing).toEqual([])
    expect(track.coverSmall).toContain('-v2-400.webp')
    // Admin-only writes (2 Jan 2027): the Edge function must gate
    // SET/DEL on the server-side admin check, not the role claim.
    expect(edge).toContain('admin_only')
    expect(edge).toContain('tokenVerified')
  })
})

import { readFileSync } from 'node:fs'
describe('redis webdriver guard (Sentry redis_network)', () => { it('does not report redis failures from automated browsers', () => { expect(readFileSync('src/lib/redisGuard.js','utf8')).toContain('navigator.webdriver') }) })

describe('redisGuard boundaries (Stryker weak-gate fix, 22 Dec 2026)', () => {
  it('status enabled/pct exact at budget boundaries', async () => {
    await loadGuard()
    setUsed(99)
    expect(guard.getRedisGuardStatus()).toMatchObject({ enabled: true, used: 99, budget: 100, pctUsed: 99, circuit: 'closed', redisConfigured: true })
    setUsed(100)
    expect(guard.getRedisGuardStatus()).toMatchObject({ enabled: false, used: 100, pctUsed: 100 })
    setUsed(101)
    expect(guard.getRedisGuardStatus().enabled).toBe(false)
    mockState.budget = 3
    setUsed(1)
    expect(guard.getRedisGuardStatus().pctUsed).toBe(33.3)
    setUsed(2)
    expect(guard.getRedisGuardStatus().pctUsed).toBe(66.7)
    mockState.budget = 0
    setUsed(0)
    expect(guard.getRedisGuardStatus()).toMatchObject({ enabled: false, pctUsed: 0 })
    mockState.budget = 100
    mockState.configured = false
    setUsed(0)
    expect(guard.getRedisGuardStatus()).toMatchObject({ enabled: false, redisConfigured: false })
  })

  it('corrupt / negative / zero budget counter reads as 0, fractional truncates', async () => {
    await loadGuard()
    for (const [raw, used] of [['abc', 0], ['-5', 0], ['0', 0], ['', 0], ['12.9', 12], [' 7', 7]]) {
      lsStore.set(budgetKey(), raw)
      expect(guard.getRedisGuardStatus().used).toBe(used)
    }
    lsStore.delete(budgetKey())
    expect(guard.getRedisGuardStatus().used).toBe(0)
  })

  it('budget key is YYYY-MM with zero-padded month', async () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date(2026, 0, 5, 12, 0, 0))
      lsStore.set('nandha-redis-budget:2026-01', '42')
      await loadGuard()
      expect(guard.getRedisGuardStatus().used).toBe(42)
    } finally {
      vi.useRealTimers()
    }
  })

  it('Redis hit serves value, loader never runs; memory then localStorage tiers serve repeats', async () => {
    fetchMock = vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ result: JSON.stringify({ tracks: [1] }) }) }))
    vi.stubGlobal('fetch', fetchMock)
    await loadGuard()
    const loader = vi.fn(async () => ({ tracks: [2] }))
    await expect(guard.cachedFetch('home', loader, { priority: 'high' })).resolves.toEqual({ tracks: [1] })
    expect(loader).not.toHaveBeenCalled()
    // Memory tier: no second Redis call.
    await expect(guard.cachedFetch('home', loader, { priority: 'high' })).resolves.toEqual({ tracks: [1] })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // Invalidate memory only: localStorage tier serves, still no fetch/loader.
    guard.invalidateCachedFetch('home')
    await expect(guard.cachedFetch('home', loader, { priority: 'high' })).resolves.toEqual({ tracks: [1] })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(loader).not.toHaveBeenCalled()
    // Exact Redis read URL + read-only auth + abort signal.
    const [url, opts] = fetchMock.mock.calls[0]
    expect(url).toBe('https://example.upstash.io/get/nandha%3Anandha-cache-v2%3Ahome')
    expect(opts.headers).toEqual({ Authorization: 'Bearer read-only-token' })
    expect(opts.signal).toBeInstanceOf(AbortSignal)
  })

  it('bad-json / non-string result / unparseable body all fall back to loader', async () => {
    const bodies = [
      { result: '{not json' }, { result: 42 }, { result: { a: 1 } }, { result: null }, {}, null,
    ]
    let n = 0
    for (const body of bodies) {
      n += 1
      fetchMock = vi.fn(async () => ({ status: 200, ok: true, json: async () => body }))
      vi.stubGlobal('fetch', fetchMock)
      await loadGuard()
      await expect(guard.cachedFetch(`k${n}`, async () => `loaded-${n}`, { priority: 'high' })).resolves.toBe(`loaded-${n}`)
    }
    fetchMock = vi.fn(async () => ({ status: 200, ok: true, json: async () => { throw new Error('bad body') } }))
    vi.stubGlobal('fetch', fetchMock)
    await loadGuard()
    await expect(guard.cachedFetch('kbody', async () => 'loaded-body', { priority: 'high' })).resolves.toBe('loaded-body')
  })

  it('http failure: exact report + api_error, circuit opens only on 3rd consecutive', async () => {
    fetchMock = vi.fn(async () => ({ status: 500, ok: false, json: async () => ({}) }))
    vi.stubGlobal('fetch', fetchMock)
    await loadGuard()
    await guard.cachedFetch('h1', async () => 'v1', { priority: 'high' })
    expect(apiErrorCalls).toEqual([['upstash-redis', 500, 'http-500']])
    expect(reportCalls).toHaveLength(1)
    expect(reportCalls[0][0].message).toBe('redis_http-500')
    expect(reportCalls[0][1]).toEqual({ source: 'redis', op: 'get', kind: 'http-500', extra: { redisStatus: 500 } })
    expect(guard.getRedisGuardStatus().circuit).toBe('closed')
    expect(guard.getRedisGuardStatus().enabled).toBe(true)
    await guard.cachedFetch('h2', async () => 'v2', { priority: 'high' })
    expect(guard.getRedisGuardStatus().circuit).toBe('closed')
    await guard.cachedFetch('h3', async () => 'v3', { priority: 'high' })
    expect(guard.getRedisGuardStatus().circuit).toBe('open')
    expect(guard.getRedisGuardStatus().enabled).toBe(false)
    // Same-reason reports deduped inside 5 min.
    expect(reportCalls).toHaveLength(1)
  })

  it('quota failure: exact report + api_error and immediate open', async () => {
    fetchMock = vi.fn(async () => ({ status: 429, ok: false, json: async () => ({}) }))
    vi.stubGlobal('fetch', fetchMock)
    await loadGuard()
    await guard.cachedFetch('q1', async () => 'v', { priority: 'high' })
    expect(apiErrorCalls).toEqual([['upstash-redis', 429, 'quota']])
    expect(reportCalls[0][0].message).toBe('redis_quota')
    expect(reportCalls[0][1].kind).toBe('quota')
    expect(guard.getRedisGuardStatus().circuit).toBe('open')
  })

  it('network failure reports redis_network with null status', async () => {
    fetchMock = vi.fn(async () => { throw new Error('down') })
    vi.stubGlobal('fetch', fetchMock)
    await loadGuard()
    await guard.cachedFetch('n1', async () => 'v', { priority: 'high' })
    expect(apiErrorCalls).toEqual([['upstash-redis', null, 'network']])
    expect(reportCalls[0][0].message).toBe('redis_network')
    expect(reportCalls[0][1].extra).toEqual({ redisStatus: null })
  })

  it('report dedupe: same reason suppressed <5min, re-reported at exactly 5min, new reason immediate', async () => {
    await loadGuard()
    mockState.invokeError = { context: { status: 400 } }
    await guard.redisDelViaProxy('home')
    expect(reportCalls).toHaveLength(1)
    expect(reportCalls[0][0].message).toBe('redis_write-400')
    now += 5 * 60 * 1000 - 1
    await guard.redisDelViaProxy('home')
    expect(reportCalls).toHaveLength(1)
    now += 1
    await guard.redisDelViaProxy('home')
    expect(reportCalls).toHaveLength(2)
    // Different reason inside the window reports immediately.
    mockState.invokeError = { context: { status: 401 } }
    await guard.redisDelViaProxy('home')
    expect(reportCalls).toHaveLength(3)
    expect(reportCalls[2][0].message).toBe('redis_write-401')
  })

  it('automated browser (webdriver) never reports, real browser does', async () => {
    fetchMock = vi.fn(async () => ({ status: 500, ok: false, json: async () => ({}) }))
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(navigator, 'webdriver', { value: true, configurable: true })
    try {
      await loadGuard()
      await guard.cachedFetch('w1', async () => 'v', { priority: 'high' })
      expect(reportCalls).toHaveLength(0)
      expect(apiErrorCalls).toHaveLength(0)
    } finally {
      Object.defineProperty(navigator, 'webdriver', { value: false, configurable: true })
    }
  })
})

describe('redisGuard cache tiers + write proxy boundaries', () => {
  it('memory/localStorage expiry exact: hit at expiresAt, miss 1ms after, ls entry removed', async () => {
    mockState.configured = false
    await loadGuard()
    let calls = 0
    const loader = async () => `v${++calls}`
    await expect(guard.cachedFetch('exp', loader, { ttlSeconds: 10 })).resolves.toBe('v1')
    now += 10_000
    await expect(guard.cachedFetch('exp', loader, { ttlSeconds: 10 })).resolves.toBe('v1')
    expect(calls).toBe(1)
    now += 1
    await expect(guard.cachedFetch('exp', loader, { ttlSeconds: 10 })).resolves.toBe('v2')
    expect(calls).toBe(2)
  })

  it('pre-seeded localStorage: fresh hit, expired/corrupt/null removed and loader serves', async () => {
    mockState.configured = false
    await loadGuard()
    const key = 'nandha-cache-v2:seeded'
    lsStore.set(key, JSON.stringify({ value: 'from-ls', expiresAt: now }))
    const loader = vi.fn(async () => 'from-loader')
    await expect(guard.cachedFetch('seeded', loader)).resolves.toBe('from-ls')
    expect(loader).not.toHaveBeenCalled()

    guard.invalidateCachedFetch('seeded')
    lsStore.set(key, JSON.stringify({ value: 'stale', expiresAt: now - 1 }))
    await expect(guard.cachedFetch('seeded', loader)).resolves.toBe('from-loader')
    expect(lsStore.get(key)).toContain('from-loader')

    guard.invalidateCachedFetch('seeded')
    lsStore.set(key, '{corrupt')
    await expect(guard.cachedFetch('seeded', loader)).resolves.toBe('from-loader')

    guard.invalidateCachedFetch('seeded')
    lsStore.set(key, 'null')
    await expect(guard.cachedFetch('seeded', loader)).resolves.toBe('from-loader')
    expect(loader).toHaveBeenCalledTimes(3)
  })

  it('falsy-but-real loader values (0/false/empty string) are cached; null/undefined are not', async () => {
    mockState.configured = false
    await loadGuard()
    for (const [key, value] of [['zero', 0], ['no', false], ['empty', '']]) {
      const loader = vi.fn(async () => value)
      await expect(guard.cachedFetch(key, loader)).resolves.toBe(value)
      await expect(guard.cachedFetch(key, loader)).resolves.toBe(value)
      expect(loader).toHaveBeenCalledTimes(1)
    }
    for (const [key, value] of [['nil', null], ['undef', undefined]]) {
      const loader = vi.fn(async () => value)
      await expect(guard.cachedFetch(key, loader)).resolves.toBe(value)
      await expect(guard.cachedFetch(key, loader)).resolves.toBe(value)
      expect(loader).toHaveBeenCalledTimes(2)
    }
    // No SET for null/undefined, SET for real values.
    await new Promise((r) => setTimeout(r, 0))
    expect(invokeCalls).toHaveLength(0)
  })

  it('concurrent same-key calls coalesce to one loader; different keys do not', async () => {
    mockState.configured = false
    await loadGuard()
    let release
    const loader = vi.fn(() => new Promise((r) => { release = () => r('shared') }))
    const a = guard.cachedFetch('same', loader)
    const b = guard.cachedFetch('same', loader)
    expect(loader).toHaveBeenCalledTimes(1)
    release()
    await expect(Promise.all([a, b])).resolves.toEqual(['shared', 'shared'])

    const loader2 = vi.fn(async () => 'x')
    await Promise.all([guard.cachedFetch('d1', loader2), guard.cachedFetch('d2', loader2)])
    expect(loader2).toHaveBeenCalledTimes(2)
  })

  it('invalidate during in-flight does not delete the replacement request', async () => {
    mockState.configured = false
    await loadGuard()
    let release1; let release2
    const first = guard.cachedFetch('race', () => new Promise((r) => { release1 = () => r('first') }))
    guard.invalidateCachedFetch('race')
    const loader2 = vi.fn(() => new Promise((r) => { release2 = () => r('second') }))
    const second = guard.cachedFetch('race', loader2)
    release1()
    await expect(first).resolves.toBe('first')
    // Third call must join the still-in-flight second request.
    const third = guard.cachedFetch('race', loader2)
    expect(loader2).toHaveBeenCalledTimes(1)
    release2()
    await expect(Promise.all([second, third])).resolves.toEqual(['second', 'second'])
  })

  it('invalidate one key and invalidate-all clear memory tier', async () => {
    mockState.configured = false
    await loadGuard()
    const loader = vi.fn(async () => 'v')
    await guard.cachedFetch('a', loader)
    await guard.cachedFetch('b', loader)
    expect(loader).toHaveBeenCalledTimes(2)
    guard.invalidateCachedFetch('a')
    lsStore.delete('nandha-cache-v2:a')
    await guard.cachedFetch('a', loader)
    expect(loader).toHaveBeenCalledTimes(3)
    await guard.cachedFetch('b', loader)
    expect(loader).toHaveBeenCalledTimes(3)
    guard.invalidateCachedFetch()
    lsStore.delete('nandha-cache-v2:a')
    lsStore.delete('nandha-cache-v2:b')
    await guard.cachedFetch('a', loader)
    await guard.cachedFetch('b', loader)
    expect(loader).toHaveBeenCalledTimes(5)
  })

  it('half-open exact boundary + single probe: concurrent key falls back, probe success closes', async () => {
    fetchMock = vi.fn(async () => ({ status: 429, ok: false, json: async () => ({}) }))
    vi.stubGlobal('fetch', fetchMock)
    await loadGuard()
    await guard.cachedFetch('open1', async () => 'v', { priority: 'high' })
    expect(guard.getRedisGuardStatus().circuit).toBe('open')
    now += 5 * 60 * 1000 - 1
    expect(guard.getRedisGuardStatus().circuit).toBe('open')
    now += 1
    expect(guard.getRedisGuardStatus().circuit).toBe('half-open')

    let releaseProbe
    fetchMock = vi.fn(() => new Promise((r) => { releaseProbe = () => r(missResponse()) }))
    vi.stubGlobal('fetch', fetchMock)
    const probe = guard.cachedFetch('probe', async () => 'probe-loaded', { priority: 'high' })
    await new Promise((r) => setTimeout(r, 0))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // Concurrent key: no second probe, loader serves.
    await expect(guard.cachedFetch('other', async () => 'other-loaded', { priority: 'high' })).resolves.toBe('other-loaded')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    releaseProbe()
    await expect(probe).resolves.toBe('probe-loaded')
    expect(guard.getRedisGuardStatus().circuit).toBe('closed')
  })

  it('budget exact: used=99 still calls Redis, used=100 never does', async () => {
    await loadGuard()
    setUsed(99)
    await guard.cachedFetch('b99', async () => 'v', { priority: 'high' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    guard.invalidateCachedFetch('b99')
    lsStore.delete('nandha-cache-v2:b99')
    setUsed(100)
    await guard.cachedFetch('b100', async () => 'v', { priority: 'high' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('write proxy exact bodies: SET ttl/value/key and multi-key DEL, empty DEL is no-op', async () => {
    await loadGuard()
    await guard.cachedFetch('home', async () => ({ tracks: [] }), { priority: 'high', ttlSeconds: 123 })
    await new Promise((r) => setTimeout(r, 0))
    expect(invokeCalls).toHaveLength(1)
    expect(invokeCalls[0][1].body).toEqual({
      op: 'set', key: 'nandha:nandha-cache-v2:home', value: '{"tracks":[]}', ttlSeconds: 123,
    })
    await expect(guard.redisDelViaProxy('home', 'track:1')).resolves.toBe(true)
    expect(invokeCalls[1][1].body).toEqual({
      op: 'del', keys: ['nandha:nandha-cache-v2:home', 'nandha:nandha-cache-v2:track:1'],
    })
    const before = readUsed()
    await expect(guard.redisDelViaProxy()).resolves.toBe(false)
    expect(invokeCalls).toHaveLength(2)
    expect(readUsed()).toBe(before)
  })

  it('write proxy failure shapes: ok:false, null data, invoke throw — exact capture, never throws', async () => {
    await loadGuard()
    mockState.invokeData = { ok: false }
    await expect(guard.redisDelViaProxy('home')).resolves.toBe(false)
    expect(apiErrorCalls).toEqual([['redis-cache', null, 'del']])
    expect(reportCalls[0][0].message).toBe('redis_write-error')

    apiErrorCalls.length = 0
    mockState.invokeData = null
    await expect(guard.redisDelViaProxy('home')).resolves.toBe(false)
    expect(apiErrorCalls).toEqual([['redis-cache', null, 'del']])

    apiErrorCalls.length = 0
    reportCalls.length = 0
    mockState.invokeThrow = true
    await expect(guard.redisDelViaProxy('home')).resolves.toBe(false)
    expect(apiErrorCalls).toEqual([['redis-cache', null, 'del']])
    expect(reportCalls[0][0].message).toBe('redis_write-network')
  })

  it('session without access_token never calls write proxy', async () => {
    await loadGuard()
    for (const session of [null, {}, { access_token: '' }, { access_token: null }]) {
      mockState.session = session
      await expect(guard.redisDelViaProxy('home')).resolves.toBe(false)
    }
    expect(invokeCalls).toHaveLength(0)
    expect(readUsed()).toBe(0)
  })

  it('localStorage unavailable or throwing: loader still serves, status used=0', async () => {
    vi.stubGlobal('localStorage', undefined)
    await loadGuard()
    await expect(guard.cachedFetch('nostore', async () => 'v', { priority: 'high' })).resolves.toBe('v')
    expect(guard.getRedisGuardStatus().used).toBe(0)

    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('denied') },
      setItem: () => { throw new Error('denied') },
      removeItem: () => { throw new Error('denied') },
    })
    await loadGuard()
    await expect(guard.cachedFetch('throwstore', async () => 'v2', { priority: 'high' })).resolves.toBe('v2')
    expect(guard.getRedisGuardStatus().used).toBe(0)
  })
})

describe('redisGuard exact skipped reasons + ttl arithmetic (Stryker full-list)', () => {
  it('unconfigured / budget-exhausted serve loader, fetch never called, status exact', async () => {
    mockState.configured = false
    await loadGuard()
    await expect(guard.cachedFetch('uncfg', async () => 'v', { priority: 'high' })).resolves.toBe('v')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(guard.getRedisGuardStatus()).toMatchObject({ enabled: false, redisConfigured: false, circuit: 'closed' })

    mockState.configured = true
    setUsed(100)
    await loadGuard()
    await expect(guard.cachedFetch('budget', async () => 'v2', { priority: 'high' })).resolves.toBe('v2')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(guard.getRedisGuardStatus()).toMatchObject({ enabled: false, used: 101, pctUsed: 101 }) // +1: fire-and-forget SET counted
  })

  it('localStorage tier stores exact expiresAt = now + ttlSeconds*1000', async () => {
    await loadGuard()
    await guard.cachedFetch('ttlkey', async () => ({ a: 1 }), { ttlSeconds: 123, priority: 'high' })
    const raw = lsStore.get('nandha-cache-v2:ttlkey')
    expect(JSON.parse(raw)).toEqual({ value: { a: 1 }, expiresAt: now + 123_000 })
  })

  it('memory tier: value served at expiresAt exactly, expired 1ms after', async () => {
    await loadGuard()
    let calls = 0
    const loader = async () => { calls += 1; return `v${calls}` }
    await expect(guard.cachedFetch('memkey', loader, { ttlSeconds: 10, priority: 'high' })).resolves.toBe('v1')
    lsStore.delete('nandha-cache-v2:memkey')
    now += 10_000
    await expect(guard.cachedFetch('memkey', loader, { ttlSeconds: 10, priority: 'high' })).resolves.toBe('v1')
    now += 1
    await expect(guard.cachedFetch('memkey', loader, { ttlSeconds: 10, priority: 'high' })).resolves.toBe('v2')
    expect(calls).toBe(2)
  })

  it('invalidateCachedFetch(key) drops only that key; no-arg drops all', async () => {
    await loadGuard()
    let calls = 0
    const loader = async () => { calls += 1; return calls }
    await guard.cachedFetch('k1', loader, { priority: 'high' })
    await guard.cachedFetch('k2', loader, { priority: 'high' })
    guard.invalidateCachedFetch('k1')
    lsStore.clear()
    await expect(guard.cachedFetch('k1', loader, { priority: 'high' })).resolves.toBe(3)
    await expect(guard.cachedFetch('k2', loader, { priority: 'high' })).resolves.toBe(2)
    guard.invalidateCachedFetch()
    await expect(guard.cachedFetch('k2', loader, { priority: 'high' })).resolves.toBe(4)
  })

  it('redis GET sends exact URL, auth header and abort signal', async () => {
    fetchMock.mockImplementation(async () => ({ status: 200, ok: true, json: async () => ({ result: JSON.stringify({ t: 1 }) }) }))
    await loadGuard()
    await expect(guard.cachedFetch('home', async () => 'loader', { priority: 'high' })).resolves.toEqual({ t: 1 })
    const [url, opts] = fetchMock.mock.calls[0]
    expect(url).toBe('https://example.upstash.io/get/nandha%3Anandha-cache-v2%3Ahome')
    expect(opts.headers.Authorization).toMatch(/^Bearer .+/)
    expect(opts.signal).toBeInstanceOf(AbortSignal)
  })
})

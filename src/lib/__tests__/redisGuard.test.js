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
    session: { access_token: 'session-jwt-token' },
    sessionError: false,
    invokeError: null,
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
    functions: {
      invoke: async (...args) => {
        invokeCalls.push(args)
        if (mockState.invokeError) return { data: null, error: mockState.invokeError }
        return { data: { ok: true }, error: null }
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
  mockState.session = { access_token: 'session-jwt-token' }
  mockState.sessionError = false
  mockState.invokeError = null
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
    // Verified-value rebuild must carry coverSmall too (non-admin SET).
    expect(edge).toContain('coverSmall: smallCover(cardCover(row.cover_url))')
  })
})

import { readFileSync } from 'node:fs'
describe('redis webdriver guard (Sentry redis_network)', () => { it('does not report redis failures from automated browsers', () => { expect(readFileSync('src/lib/redisGuard.js','utf8')).toContain('navigator.webdriver') }) })

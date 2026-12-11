// Area C-ADMIN fix pass (28 Nov 2026): cache.js recordPlay /
// flushPlays (slug→UUID resolution, drop-unresolvable, M12 re-queue
// only resolvable rows) and M35 (only the 'home' Redis key is ever
// deleted — 'tracks' / 'search' keys can never exist).
//
// The module is re-imported fresh per test (vi.resetModules) so the
// play buffer starts empty. The supabase + supabaseCatalog mocks read
// hoisted mutable state, so each test controls resolution and insert
// failures.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const UUID1 = '11111111-2222-3333-4444-555555555555'
const UUID2 = '22222222-3333-4444-5555-666666666666'

const { resolveState, insertState, insertCalls, redisDelCalls, redisDelState, supabaseState } = vi.hoisted(() => {
  const resolveState = { map: {} }
  const insertState = { error: null }
  const insertCalls = []
  const redisDelCalls = []
  // A deferred Redis DEL for the ordering test: when armed, the
  // DEL stays pending until the test releases it.
  const redisDelState = { promise: null, resolve: null }
  const supabaseState = { value: null, sessionUserId: null }
  return { resolveState, insertState, insertCalls, redisDelCalls, redisDelState, supabaseState }
})

vi.mock('../redisGuard.js', () => ({
  redisDelViaProxy: (...keys) => {
    redisDelCalls.push(keys)
    return redisDelState.promise ?? Promise.resolve(true)
  },
  invalidateCachedFetch: () => {},
}))

vi.mock('../supabase.js', () => ({
  get supabase() {
    return supabaseState.value
  },
}))

vi.mock('../supabaseCatalog.js', () => ({
  resolveTrackDbIds: async (ids) => {
    const out = new Map((ids || []).map((id) => [id, resolveState.map[id] ?? null]))
    if (resolveState.lookupFailed) out.lookupFailed = true
    return out
  },
}))

function fakeSupabase() {
  return {
    rpc: async (fn, args) => {
      if (fn !== 'record_plays') throw new Error('unexpected rpc ' + fn)
      insertCalls.push({ table: 'play_events', rows: args.p_plays })
      return { error: insertState.error }
    },
    auth: {
      getSession: async () => ({
        data: {
          session: supabaseState.sessionUserId
            ? { user: { id: supabaseState.sessionUserId } }
            : null,
        },
      }),
    },
  }
}

let cache

async function loadCache() {
  vi.resetModules()
  cache = await import('../cache.js')
  return cache
}

beforeEach(() => {
  resolveState.map = {}
  resolveState.lookupFailed = false
  insertState.error = null
  insertCalls.length = 0
  redisDelCalls.length = 0
  redisDelState.promise = null
  redisDelState.resolve = null
  supabaseState.value = fakeSupabase()
  supabaseState.sessionUserId = null
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('recordPlay / flushPlays', () => {
  it('flushes buffered counts with slugs resolved to DB uuids', async () => {
    await loadCache()
    resolveState.map = { slug1: UUID1, slug2: UUID2 }
    cache.recordPlay('slug1')
    cache.recordPlay('slug1')
    cache.recordPlay('slug2')
    const res = await cache.flushPlays()
    expect(res).toEqual({ flushed: 2 })
    expect(insertCalls).toHaveLength(1)
    expect(insertCalls[0].table).toBe('play_events')
    expect(insertCalls[0].rows).toEqual([
      { track_id: UUID1, count: 2 },
      { track_id: UUID2, count: 1 },
    ])
    // Buffer is empty after a successful flush.
    expect(await cache.flushPlays()).toEqual({ flushed: 0 })
    expect(insertCalls).toHaveLength(1)
  })

  it('never sends user_id or timestamps — the server derives them (023)', async () => {
    await loadCache()
    resolveState.map = { slug1: UUID1 }
    supabaseState.sessionUserId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    cache.recordPlay('slug1')
    const res = await cache.flushPlays()
    expect(res).toEqual({ flushed: 1 })
    expect(insertCalls[0].rows).toEqual([{ track_id: UUID1, count: 1 }])
    expect(insertCalls[0].rows[0]).not.toHaveProperty('user_id')
    expect(insertCalls[0].rows[0]).not.toHaveProperty('played_at')
  })

  it('drops rows that cannot be resolved (local-only track) and never retries them', async () => {
    await loadCache()
    resolveState.map = { known: UUID1 }
    cache.recordPlay('known')
    cache.recordPlay('unknown-local')
    const res = await cache.flushPlays()
    expect(res).toEqual({ flushed: 1 })
    expect(insertCalls).toHaveLength(1)
    expect(insertCalls[0].rows).toHaveLength(1)
    expect(insertCalls[0].rows[0].track_id).toBe(UUID1)
    // The dropped row is gone for good — the next flush is a no-op.
    expect(await cache.flushPlays()).toEqual({ flushed: 0 })
    expect(insertCalls).toHaveLength(1)
  })

  it('returns no-db-id when nothing resolves, and drops those rows', async () => {
    await loadCache()
    resolveState.map = {}
    cache.recordPlay('local-only')
    const res = await cache.flushPlays()
    expect(res).toEqual({ flushed: 0, skipped: 'no-db-id' })
    expect(insertCalls).toHaveLength(0)
    expect(await cache.flushPlays()).toEqual({ flushed: 0 })
  })

  it('M12: on insert failure only the RESOLVABLE rows are re-queued', async () => {
    await loadCache()
    resolveState.map = { known: UUID1 }
    insertState.error = { message: 'insert failed' }
    // Task 1: a failed entry backs off 60s before it may retry —
    // the immediate retry below would return skipped: 'backoff'.
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => 1_700_000_000_000)
    cache.recordPlay('known')
    cache.recordPlay('known')
    cache.recordPlay('unknown-local')
    const failed = await cache.flushPlays()
    expect(failed.flushed).toBe(0)
    expect(failed.error).toMatch(/insert failed/)
    expect(insertCalls).toHaveLength(1)

    // The insert works now: only the resolvable row retries, with
    // its count preserved; the dropped row never comes back.
    insertState.error = null
    nowSpy.mockImplementation(() => 1_700_000_000_000 + 61_000)
    const retried = await cache.flushPlays()
    expect(retried).toEqual({ flushed: 1 })
    expect(insertCalls).toHaveLength(2)
    expect(insertCalls[1].rows).toEqual([
      { track_id: UUID1, count: 2 },
    ])
    expect(await cache.flushPlays()).toEqual({ flushed: 0 })
  })

  it('empty buffer is a no-op', async () => {
    await loadCache()
    expect(await cache.flushPlays()).toEqual({ flushed: 0 })
    expect(insertCalls).toHaveLength(0)
  })

  it('no-supabase path returns skipped and does not insert', async () => {
    supabaseState.value = null
    await loadCache()
    cache.recordPlay('slug1')
    const res = await cache.flushPlays()
    expect(res).toEqual({ flushed: 0, skipped: 'no-supabase' })
    expect(insertCalls).toHaveLength(0)
  })
})

describe('M35 — Redis DELs only ever target the home key', () => {
  it('invalidateCatalog deletes only "home" from Redis', async () => {
    await loadCache()
    await cache.invalidateCatalog()
    expect(redisDelCalls).toEqual([['home']])
  })

  it('invalidateTrack does not call Redis at all', async () => {
    await loadCache()
    await cache.invalidateTrack('some-track')
    expect(redisDelCalls).toEqual([])
  })

  it('invalidateSearch does not call Redis at all', async () => {
    await loadCache()
    await cache.invalidateSearch()
    expect(redisDelCalls).toEqual([])
  })

  it('invalidateHome deletes only "home"', async () => {
    await loadCache()
    await cache.invalidateHome()
    expect(redisDelCalls).toEqual([['home']])
  })
})

describe('invalidateCatalog ordering (28 Nov 2026)', () => {
  it('invalidates React Query BEFORE the Redis DEL resolves', async () => {
    await loadCache()
    // Arm a deferred DEL: the network round-trip stays pending.
    let releaseDel
    redisDelState.promise = new Promise((resolve) => {
      releaseDel = resolve
    })
    redisDelState.resolve = releaseDel
    const order = []
    cache.bindQueryClient({
      invalidateQueries: () => {
        order.push('queries')
      },
    })
    const done = cache.invalidateCatalog()
    // The DEL is still pending, yet the query client must already
    // have been invalidated — the old order awaited the DEL first,
    // so the admin list kept showing the deleted row for seconds.
    expect(order).toEqual(['queries'])
    expect(redisDelCalls).toEqual([['home']])
    releaseDel(true)
    await done
    expect(order).toEqual(['queries'])
  })
})

// Item 19 — durable play queue: a play recorded while offline must
// survive a tab close and flush when connectivity returns. flushPlays
// persists the in-memory buffer to the localStorage queue before
// attempting the insert, merges any previously queued plays, and
// drops (never re-queues) rows the insert rejects for auth — a
// guest's plays have no INSERT grant, so retrying them would loop
// forever. Transient failures stay queued (durably in browsers,
// in-memory in node, where localStorage does not exist).
describe('flushPlays durable queue (item 19)', () => {
  let lsStore

  function stubLocalStorage() {
    lsStore = new Map()
    vi.stubGlobal('localStorage', {
      getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
      setItem: (k, v) => lsStore.set(k, String(v)),
      removeItem: (k) => lsStore.delete(k),
    })
  }

  beforeEach(() => {
    stubLocalStorage()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('a recorded play survives a module reload via the durable queue', async () => {
    await loadCache()
    resolveState.map = { slug1: UUID1 }
    cache.recordPlay('slug1')
    cache.recordPlay('slug1')
    // Simulate a tab close + reopen: fresh module, empty memory buffer.
    await loadCache()
    const res = await cache.flushPlays()
    expect(res).toEqual({ flushed: 1 })
    expect(insertCalls).toHaveLength(1)
    expect(insertCalls[0].rows).toEqual([
      { track_id: UUID1, count: 2 },
    ])
    // Flushed — the durable queue is empty now.
    expect(await cache.flushPlays()).toEqual({ flushed: 0 })
  })

  it('flushPlays merges durable and in-memory counts for the same track', async () => {
    await loadCache()
    resolveState.map = { slug1: UUID1 }
    lsStore.set('nandha-play-queue-v1', JSON.stringify([
      { trackId: 'slug1', count: 3, queuedAt: 1 },
    ]))
    cache.recordPlay('slug1')
    const res = await cache.flushPlays()
    expect(res).toEqual({ flushed: 1 })
    expect(insertCalls[0].rows).toEqual([
      { track_id: UUID1, count: 4 },
    ])
  })

  it('an auth rejection (42501) drops the plays instead of re-queueing', async () => {
    await loadCache()
    resolveState.map = { slug1: UUID1 }
    insertState.error = { message: 'permission denied', code: '42501' }
    cache.recordPlay('slug1')
    const failed = await cache.flushPlays()
    expect(failed.flushed).toBe(0)
    expect(failed.dropped).toBe('auth')
    expect(insertCalls).toHaveLength(1)
    // No retry: the next flush is a no-op and the queue is empty.
    insertState.error = null
    expect(await cache.flushPlays()).toEqual({ flushed: 0 })
    expect(insertCalls).toHaveLength(1)
    expect(lsStore.get('nandha-play-queue-v1')).toBe('[]')
  })

  it('guest auth rejection is expected and not error-reported', async () => {
    await loadCache()
    const { getErrors } = await import('../errors.js')
    resolveState.map = { slug1: UUID1 }
    insertState.error = { message: 'permission denied', code: '42501', status: 403 }
    cache.recordPlay('slug1')
    expect((await cache.flushPlays()).dropped).toBe('auth')
    expect(getErrors()).toEqual([])
  })

  it('signed-in auth rejection is preserved and error-reported', async () => {
    await loadCache()
    const { getErrors } = await import('../errors.js')
    supabaseState.sessionUserId = 'user-1'
    resolveState.map = { slug1: UUID1 }
    insertState.error = { message: 'permission denied', code: '42501', status: 403 }
    cache.recordPlay('slug1')
    expect((await cache.flushPlays()).dropped).toBe('auth')
    expect(getErrors()).toHaveLength(1)
    expect(getErrors()[0]).toMatchObject({
      source: 'cache',
      table: 'play_events',
      op: 'write',
      message: 'permission denied',
      code: '42501',
      status: 403,
    })
  })

  it('an auth rejection by HTTP status (403) also drops', async () => {
    await loadCache()
    resolveState.map = { slug1: UUID1 }
    insertState.error = { message: 'Forbidden', status: 403 }
    cache.recordPlay('slug1')
    const failed = await cache.flushPlays()
    expect(failed.dropped).toBe('auth')
    expect(await cache.flushPlays()).toEqual({ flushed: 0 })
    expect(insertCalls).toHaveLength(1)
  })

  it('a transient failure stays queued durably and retries after reload', async () => {
    await loadCache()
    resolveState.map = { slug1: UUID1 }
    insertState.error = { message: 'network down' }
    // Task 1: the failed entry backs off 60s before it may retry.
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => 1_700_000_000_000)
    cache.recordPlay('slug1')
    const failed = await cache.flushPlays()
    expect(failed.flushed).toBe(0)
    expect(failed.error).toMatch(/network down/)
    expect(insertCalls).toHaveLength(1)
    // Fresh module (tab reopened): the queued play is still there.
    insertState.error = null
    await loadCache()
    nowSpy.mockImplementation(() => 1_700_000_000_000 + 61_000)
    const retried = await cache.flushPlays()
    expect(retried).toEqual({ flushed: 1 })
    expect(insertCalls).toHaveLength(2)
    expect(insertCalls[1].rows).toEqual([
      { track_id: UUID1, count: 1 },
    ])
  })

  it('no-supabase flush drops the durable queue', async () => {
    await loadCache()
    lsStore.set('nandha-play-queue-v1', JSON.stringify([
      { trackId: 'slug1', count: 1, queuedAt: 1 },
    ]))
    supabaseState.value = null
    const res = await cache.flushPlays()
    expect(res).toEqual({ flushed: 0, skipped: 'no-supabase' })
    expect(lsStore.get('nandha-play-queue-v1')).toBeUndefined()
  })
})

// Task 1 (30 Nov 2026) — bounded retry with backoff. A transient
// failure no longer retries forever: the entry backs off
// exponentially (1m, 2m, 4m, 8m, capped at 15m) and after
// MAX_FLUSH_ATTEMPTS (5) failed attempts it is dropped — loudly
// (reportError naming the count), never silently. The pre-015
// trigger error (P0001 on every listener insert) was exactly the
// failure this bounds: without the cap it retried on every flush,
// forever.
describe('flushPlays backoff + max attempts (Task 1)', () => {
  let lsStore
  let nowMs

  function stubLocalStorage() {
    lsStore = new Map()
    vi.stubGlobal('localStorage', {
      getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
      setItem: (k, v) => lsStore.set(k, String(v)),
      removeItem: (k) => lsStore.delete(k),
    })
  }

  beforeEach(() => {
    stubLocalStorage()
    nowMs = 1_700_000_000_000
    // Frozen clock: advance() moves it. Restored by the top-level
    // afterEach (vi.restoreAllMocks).
    vi.spyOn(Date, 'now').mockImplementation(() => nowMs)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function advance(ms) {
    nowMs += ms
  }

  // Shared setup for the single-failure tests: one play queued, one
  // flush that fails (network down). Extracted so the two tests do
  // not repeat the same 14-line setup (Sonar duplication gate).
  async function failOneFlush() {
    await loadCache()
    resolveState.map = { slug1: UUID1 }
    insertState.error = { message: 'network down' }
    cache.recordPlay('slug1')
    const failed = await cache.flushPlays()
    expect(failed.flushed).toBe(0)
    expect(failed.error).toMatch(/network down/)
    expect(insertCalls).toHaveLength(1)
  }

  it('a failed flush is not retried until its backoff expires', async () => {
    await failOneFlush()
    // Immediate retry: skipped, no second insert attempt.
    expect(await cache.flushPlays()).toEqual({ flushed: 0, skipped: 'backoff' })
    expect(insertCalls).toHaveLength(1)
    // Past the first backoff (60s): the retry goes out.
    advance(61_000)
    insertState.error = null
    expect(await cache.flushPlays()).toEqual({ flushed: 1 })
    expect(insertCalls).toHaveLength(2)
  })

  it('backoff state survives a module reload via the durable queue', async () => {
    await failOneFlush()
    // Tab reopened: fresh module — the entry is still in backoff.
    await loadCache()
    expect(await cache.flushPlays()).toEqual({ flushed: 0, skipped: 'backoff' })
    expect(insertCalls).toHaveLength(1)
    // Past the backoff: the retry goes out with the same count.
    advance(61_000)
    insertState.error = null
    expect(await cache.flushPlays()).toEqual({ flushed: 1 })
    expect(insertCalls).toHaveLength(2)
  })

  it('drops a play after 5 failed attempts — loudly, never silently', async () => {
    await loadCache()
    resolveState.map = { slug1: UUID1 }
    insertState.error = { message: 'network down' }
    cache.recordPlay('slug1')
    let res
    for (let i = 0; i < 5; i += 1) {
      res = await cache.flushPlays()
      expect(res.flushed).toBe(0)
      expect(insertCalls).toHaveLength(i + 1)
      if (i < 4) {
        expect(res).not.toHaveProperty('dropped')
        advance(16 * 60_000) // past the longest backoff (15m cap)
      }
    }
    expect(res.dropped).toBe('max-attempts')
    // Queue is empty — no further attempts, ever.
    expect(lsStore.get('nandha-play-queue-v1')).toBe('[]')
    advance(60 * 60_000)
    expect(await cache.flushPlays()).toEqual({ flushed: 0 })
    expect(insertCalls).toHaveLength(5)
  })

  it('a successful flush never drops an entry still in backoff', async () => {
    await loadCache()
    resolveState.map = { slug1: UUID1, slug2: UUID2 }
    // slug2 failed once before and is still inside its backoff.
    lsStore.set('nandha-play-queue-v1', JSON.stringify([
      { trackId: 'slug2', count: 1, queuedAt: nowMs - 1000, attempts: 1, nextRetryAt: nowMs + 60_000 },
    ]))
    cache.recordPlay('slug1')
    const res = await cache.flushPlays()
    expect(res).toEqual({ flushed: 1 })
    expect(insertCalls).toHaveLength(1)
    expect(insertCalls[0].rows).toEqual([
      { track_id: UUID1, count: 1 },
    ])
    // slug2 is still queued, untouched, for its own retry.
    const remaining = JSON.parse(lsStore.get('nandha-play-queue-v1'))
    expect(remaining).toHaveLength(1)
    expect(remaining[0].trackId).toBe('slug2')
    expect(remaining[0].attempts).toBe(1)
  })

  it('backoff schedule is 1m, 2m, 4m, 8m, capped at 15m', async () => {
    const { playFlushBackoffMs, MAX_FLUSH_ATTEMPTS } = await import('../playSync.js')
    expect(MAX_FLUSH_ATTEMPTS).toBe(5)
    expect(playFlushBackoffMs(1)).toBe(60_000)
    expect(playFlushBackoffMs(2)).toBe(120_000)
    expect(playFlushBackoffMs(3)).toBe(240_000)
    expect(playFlushBackoffMs(4)).toBe(480_000)
    expect(playFlushBackoffMs(5)).toBe(900_000)
    expect(playFlushBackoffMs(99)).toBe(900_000)
  })
})

describe('review #10 / #11 — flushPlays keeps what it did not send', () => {
  it('#10: only the 50 rows actually sent are dropped; the rest flush next time', async () => {
    await loadCache()
    const ids = Array.from({ length: 60 }, (_, i) => `slug${i}`)
    resolveState.map = Object.fromEntries(
      ids.map((id, i) => [id, `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`]),
    )
    for (const id of ids) cache.recordPlay(id)
    const first = await cache.flushPlays()
    expect(first).toEqual({ flushed: 50, remaining: 10 })
    expect(insertCalls[0].rows).toHaveLength(50)
    const second = await cache.flushPlays()
    expect(second).toEqual({ flushed: 10 })
    expect(insertCalls[1].rows).toHaveLength(10)
    expect(await cache.flushPlays()).toEqual({ flushed: 0 })
  })

  it('#11: a failed id lookup keeps the plays queued for a retry', async () => {
    await loadCache()
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => 1_700_000_000_000)
    resolveState.map = {}
    resolveState.lookupFailed = true
    cache.recordPlay('slug1')
    const offline = await cache.flushPlays()
    expect(offline).toEqual({ flushed: 0, skipped: 'lookup-failed' })
    expect(insertCalls).toHaveLength(0)
    // Back online: the lookup works and the play is sent.
    resolveState.lookupFailed = false
    resolveState.map = { slug1: UUID1 }
    nowSpy.mockImplementation(() => 1_700_000_000_000 + 61_000)
    expect(await cache.flushPlays()).toEqual({ flushed: 1 })
    expect(insertCalls[0].rows).toEqual([{ track_id: UUID1, count: 1 }])
  })
})

// Durable play queue + Background Sync registration (item 19).
//
// The in-memory play buffer in cache.js is lost when the tab closes
// mid-offline-session. The durable queue below is the same counts in
// localStorage, so a play recorded offline survives a reload and
// flushes when connectivity returns — via the Background Sync API
// when the browser has it, and an 'online' listener otherwise.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  PLAY_QUEUE_KEY,
  MAX_QUEUED_PLAYS,
  enqueuePlays,
  readPlayQueue,
  savePlayQueue,
  clearPlayQueue,
  dropPlayQueueEntries,
} from '../playSync.js'

function stubStorage() {
  const store = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  })
  return store
}

beforeEach(() => {
  stubStorage()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('durable play queue', () => {
  it('starts empty', () => {
    expect(readPlayQueue()).toEqual([])
  })

  it('enqueuePlays merges counts per track and persists them', () => {
    enqueuePlays([{ trackId: 'a', count: 1 }])
    enqueuePlays([
      { trackId: 'a', count: 2 },
      { trackId: 'b', count: 1 },
    ])
    expect(readPlayQueue()).toEqual([
      // Task 1: every entry carries its retry state (fresh entries
      // have made 0 attempts and are due immediately).
      { trackId: 'a', count: 3, queuedAt: expect.any(Number), attempts: 0, nextRetryAt: 0 },
      { trackId: 'b', count: 1, queuedAt: expect.any(Number), attempts: 0, nextRetryAt: 0 },
    ])
  })

  it('enqueuePlays ignores empty / malformed entries', () => {
    enqueuePlays([])
    enqueuePlays([{ trackId: '', count: 1 }, { count: 2 }, null])
    expect(readPlayQueue()).toEqual([])
  })

  it('the queue caps at MAX_QUEUED_PLAYS, dropping the oldest first', () => {
    const many = Array.from({ length: MAX_QUEUED_PLAYS + 5 }, (_, i) => ({
      trackId: `t${i}`,
      count: 1,
    }))
    enqueuePlays(many)
    const queue = readPlayQueue()
    expect(queue).toHaveLength(MAX_QUEUED_PLAYS)
    expect(queue[0].trackId).toBe('t5')
    expect(queue.at(-1).trackId).toBe(`t${MAX_QUEUED_PLAYS + 4}`)
  })

  it('clearPlayQueue empties the queue', () => {
    enqueuePlays([{ trackId: 'a', count: 1 }])
    clearPlayQueue()
    expect(readPlayQueue()).toEqual([])
  })

  it('dropPlayQueueEntries removes only the matching entries', () => {
    enqueuePlays([
      { trackId: 'a', count: 1 },
      { trackId: 'b', count: 2 },
      { trackId: 'c', count: 1 },
    ])
    dropPlayQueueEntries(new Set(['a', 'c']))
    expect(readPlayQueue().map((e) => e.trackId)).toEqual(['b'])
  })

  it('savePlayQueue round-trips through localStorage', () => {
    savePlayQueue([{ trackId: 'x', count: 4, queuedAt: 123 }])
    // Task 1: cloneQueue normalises retry fields on read.
    expect(readPlayQueue()).toEqual([{ trackId: 'x', count: 4, queuedAt: 123, attempts: 0, nextRetryAt: 0 }])
  })

  it('a corrupt stored queue reads as empty instead of throwing', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => '{not json',
      setItem: () => {},
      removeItem: () => {},
    })
    expect(readPlayQueue()).toEqual([])
  })

  it('PLAY_QUEUE_KEY is versioned', () => {
    expect(PLAY_QUEUE_KEY).toMatch(/^nandha-play-queue-v\d+$/)
  })
})

describe('in-memory fallback when localStorage is unavailable', () => {
  // Node has no localStorage: the queue lives in a module-level
  // array instead. Each test loads a fresh module so the fallback
  // array starts empty.
  async function loadFresh() {
    vi.resetModules()
    vi.unstubAllGlobals()
    return import('../playSync.js')
  }

  it('enqueue + read round-trip without localStorage', async () => {
    const playSync = await loadFresh()
    playSync.enqueuePlays([{ trackId: 'a', count: 2 }])
    expect(playSync.readPlayQueue()).toEqual([
      // Task 1: every entry carries its retry state.
      { trackId: 'a', count: 2, queuedAt: expect.any(Number), attempts: 0, nextRetryAt: 0 },
    ])
  })

  it('drop + clear work on the fallback queue', async () => {
    const playSync = await loadFresh()
    playSync.enqueuePlays([
      { trackId: 'a', count: 1 },
      { trackId: 'b', count: 1 },
    ])
    playSync.dropPlayQueueEntries(new Set(['a']))
    expect(playSync.readPlayQueue().map((e) => e.trackId)).toEqual(['b'])
    playSync.clearPlayQueue()
    expect(playSync.readPlayQueue()).toEqual([])
  })

  it('dropPlayQueueEntries honours the queuedBefore cutoff', async () => {
    const playSync = await loadFresh()
    playSync.enqueuePlays([
      { trackId: 'a', count: 1 },
      { trackId: 'b', count: 1 },
    ])
    const queue = playSync.readPlayQueue()
    const cutoff = queue[0].queuedAt
    // Both entries share the same queuedAt here; a cutoff just
    // before it drops nothing, a cutoff at it drops both.
    playSync.dropPlayQueueEntries(new Set(['a', 'b']), cutoff - 1)
    expect(playSync.readPlayQueue()).toHaveLength(2)
    playSync.dropPlayQueueEntries(new Set(['a', 'b']), cutoff)
    expect(playSync.readPlayQueue()).toEqual([])
  })
})

describe('registerPlaySync', () => {
  // registerPlaySync is idempotent per module instance (the online
  // listener attaches at most once), so each test loads a FRESH
  // module — otherwise the first fallback test would arm the
  // listener and later tests could never observe an attach.
  async function loadFresh() {
    vi.resetModules()
    return import('../playSync.js')
  }

  it('uses Background Sync when SyncManager is available', async () => {
    const playSync = await loadFresh()
    const register = vi.fn(async () => undefined)
    vi.stubGlobal('window', {
      SyncManager: function SyncManager() {},
      addEventListener: vi.fn(),
    })
    vi.stubGlobal('navigator', {
      serviceWorker: { ready: Promise.resolve({ sync: { register } }) },
    })
    const flush = vi.fn()
    const res = await playSync.registerPlaySync(flush)
    expect(res).toEqual({ ok: true, method: 'background-sync' })
    expect(register).toHaveBeenCalledWith('nandha-play-flush')
    // Review #15: the online fallback is armed on this path too (the
    // sync tag is used up once it fires).
    expect(window.addEventListener).toHaveBeenCalledTimes(1)
    expect(window.addEventListener.mock.calls[0][0]).toBe('online')
  })

  it('re-registers the sync tag on every call (review #15)', async () => {
    const playSync = await loadFresh()
    const register = vi.fn(async () => undefined)
    const addEventListener = vi.fn()
    vi.stubGlobal('window', {
      SyncManager: function SyncManager() {},
      addEventListener,
    })
    vi.stubGlobal('navigator', {
      serviceWorker: { ready: Promise.resolve({ sync: { register } }) },
    })
    await playSync.registerPlaySync(() => {})
    await playSync.registerPlaySync(() => {})
    expect(register).toHaveBeenCalledTimes(2)
    expect(addEventListener).toHaveBeenCalledTimes(1)
  })

  it('falls back to an online listener when SyncManager is missing', async () => {
    const playSync = await loadFresh()
    const listeners = {}
    vi.stubGlobal('window', {
      addEventListener: (type, fn) => {
        listeners[type] = fn
      },
    })
    vi.stubGlobal('navigator', {})
    const flush = vi.fn()
    const res = await playSync.registerPlaySync(flush)
    expect(res).toEqual({ ok: true, method: 'online-fallback' })
    expect(typeof listeners.online).toBe('function')
    listeners.online()
    expect(flush).toHaveBeenCalledTimes(1)
  })

  it('falls back to online when the sync registration rejects', async () => {
    const playSync = await loadFresh()
    const listeners = {}
    vi.stubGlobal('window', {
      SyncManager: function SyncManager() {},
      addEventListener: (type, fn) => {
        listeners[type] = fn
      },
    })
    vi.stubGlobal('navigator', {
      serviceWorker: {
        ready: Promise.resolve({ sync: { register: async () => { throw new Error('no sync') } } }),
      },
    })
    const flush = vi.fn()
    const res = await playSync.registerPlaySync(flush)
    expect(res).toEqual({ ok: true, method: 'online-fallback' })
    listeners.online()
    expect(flush).toHaveBeenCalledTimes(1)
  })

  it('is safe when there is no window / navigator (node)', async () => {
    const playSync = await loadFresh()
    const res = await playSync.registerPlaySync(() => {})
    expect(res).toEqual({ ok: false, method: 'unsupported' })
  })

  it('attaches the online listener only once across calls', async () => {
    const playSync = await loadFresh()
    const addEventListener = vi.fn()
    vi.stubGlobal('window', { addEventListener })
    vi.stubGlobal('navigator', {})
    await playSync.registerPlaySync(() => {})
    await playSync.registerPlaySync(() => {})
    expect(addEventListener).toHaveBeenCalledTimes(1)
  })
})

describe('playSync null globals (Sonar reliability)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is safe when window / navigator are null', async () => {
    vi.resetModules()
    const playSync = await import('../playSync.js')
    vi.stubGlobal('window', null)
    vi.stubGlobal('navigator', null)
    await expect(playSync.registerPlaySync(() => {})).resolves.toEqual({
      ok: false,
      method: 'unsupported',
    })
  })

  it('falls back to memory when localStorage is null', () => {
    vi.stubGlobal('localStorage', null)
    enqueuePlays([{ trackId: 'null-storage', count: 1 }])
    expect(readPlayQueue()).toEqual([
      {
        trackId: 'null-storage',
        count: 1,
        queuedAt: expect.any(Number),
        attempts: 0,
        nextRetryAt: 0,
      },
    ])
    clearPlayQueue()
    expect(readPlayQueue()).toEqual([])
  })
})

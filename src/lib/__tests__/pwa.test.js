// H16: the 7-day pinned-audio TTL was enforced when listing pins but
// never on READ — an expired pin kept playing forever. getPinnedAudioBlobUrl
// must return null for expired pins and delete the stale cache entry;
// isTrackPinned must stop counting expired pins.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const DAY = 24 * 60 * 60 * 1000
const track = { id: 'vaazhvinil-orumurayenum', titleEn: 'Vaazhvinil Orumurayenum' }

let metaStore
let cacheEntries
let deletedKeys
let contentLengthByKey
let blobSizeByKey

function stubStorage() {
  const store = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  })
  return store
}

beforeEach(async () => {
  vi.resetModules()
  const store = stubStorage()
  metaStore = store
  cacheEntries = new Set()
  deletedKeys = []
  contentLengthByKey = new Map()
  blobSizeByKey = new Map()
  // pwa.js checks `'caches' in window`, so the stub must live on
  // window (as in a real browser) as well as on the global.
  const cachesStub = {
    open: async () => ({
      match: async (key) => {
        const url = typeof key === 'string' ? key : key.url
        if (!cacheEntries.has(url)) return null
        const size = blobSizeByKey.get(url) ?? 5
        const contentLength = contentLengthByKey.has(url)
          ? contentLengthByKey.get(url)
          : String(size)
        return {
          headers: {
            get: (name) =>
              name.toLowerCase() === 'content-length' ? contentLength : null,
          },
          blob: async () => new Blob([new Uint8Array(size)]),
        }
      },
      put: async (key) => {
        cacheEntries.add(typeof key === 'string' ? key : key.url)
      },
      delete: async (key) => {
        deletedKeys.push(key)
        return cacheEntries.delete(key)
      },
      keys: async () => [...cacheEntries].map((url) => ({ url })),
    }),
    delete: async () => true,
  }
  vi.stubGlobal('caches', cachesStub)
  vi.stubGlobal('window', { dispatchEvent: () => {}, addEventListener: () => {}, caches: cachesStub })
  vi.stubGlobal('location', { origin: 'http://localhost:5173' })
})

async function loadPwa() {
  return import('../pwa.js')
}

describe('pinned-audio TTL on read (H16)', () => {
  it('returns a blob URL for a fresh pin', async () => {
    const pwa = await loadPwa()
    metaStore.set('nandha-pinned-meta', JSON.stringify([
      { url: pwa.pinnedAudioKey(track), trackId: track.id, title: track.titleEn, pinnedAt: Date.now() },
    ]))
    cacheEntries.add(pwa.pinnedAudioKey(track))
    const url = await pwa.getPinnedAudioBlobUrl(track, { isSignedIn: true })
    expect(typeof url).toBe('string')
    expect(url.startsWith('blob:')).toBe(true)
  })

  it('returns null for an expired pin and deletes the cache entry', async () => {
    const pwa = await loadPwa()
    const key = pwa.pinnedAudioKey(track)
    metaStore.set('nandha-pinned-meta', JSON.stringify([
      { url: key, trackId: track.id, title: track.titleEn, pinnedAt: Date.now() - 8 * DAY },
    ]))
    cacheEntries.add(key)
    const url = await pwa.getPinnedAudioBlobUrl(track, { isSignedIn: true })
    expect(url).toBeNull()
    expect(deletedKeys).toContain(key)
    expect(cacheEntries.has(key)).toBe(false)
    const meta = JSON.parse(metaStore.get('nandha-pinned-meta'))
    expect(meta).toEqual([])
  })

  it('a pin exactly 7 days old is expired', async () => {
    const pwa = await loadPwa()
    metaStore.set('nandha-pinned-meta', JSON.stringify([
      { url: pwa.pinnedAudioKey(track), trackId: track.id, title: track.titleEn, pinnedAt: Date.now() - 7 * DAY },
    ]))
    cacheEntries.add(pwa.pinnedAudioKey(track))
    expect(await pwa.getPinnedAudioBlobUrl(track, { isSignedIn: true })).toBeNull()
  })

  it('returns null when there is no pin at all', async () => {
    const pwa = await loadPwa()
    expect(await pwa.getPinnedAudioBlobUrl(track, { isSignedIn: true })).toBeNull()
  })

  it('isTrackPinned is false for an expired pin, true for a fresh one', async () => {
    const pwa = await loadPwa()
    metaStore.set('nandha-pinned-meta', JSON.stringify([
      { url: pwa.pinnedAudioKey(track), trackId: track.id, title: track.titleEn, pinnedAt: Date.now() - 8 * DAY },
    ]))
    cacheEntries.add(pwa.pinnedAudioKey(track))
    expect(await pwa.isTrackPinned(track)).toBe(false)

    metaStore.set('nandha-pinned-meta', JSON.stringify([
      { url: pwa.pinnedAudioKey(track), trackId: track.id, title: track.titleEn, pinnedAt: Date.now() },
    ]))
    expect(await pwa.isTrackPinned(track)).toBe(true)
  })
})

// Item 19 — the signed-in gate for offline playback. A pin is a
// full song on the device: a signed-out user must never play it, even
// though the bytes are still cached. The pin itself is NOT deleted —
// signing back in restores playback. The gate is fail-closed: a
// caller that does not say the user is signed in gets null.
describe('signed-in gate for pinned playback (item 19)', () => {
  it('returns null for a signed-out user and keeps the pin', async () => {
    const pwa = await loadPwa()
    const key = pwa.pinnedAudioKey(track)
    metaStore.set('nandha-pinned-meta', JSON.stringify([
      { url: key, trackId: track.id, title: track.titleEn, pinnedAt: Date.now() },
    ]))
    cacheEntries.add(key)
    expect(await pwa.getPinnedAudioBlobUrl(track, { isSignedIn: false })).toBeNull()
    // Fail-closed default: no opts at all is also a signed-out read.
    expect(await pwa.getPinnedAudioBlobUrl(track)).toBeNull()
    // The pin survives — nothing was deleted, so sign-in restores it.
    expect(deletedKeys).toEqual([])
    expect(cacheEntries.has(key)).toBe(true)
    const meta = JSON.parse(metaStore.get('nandha-pinned-meta'))
    expect(meta).toHaveLength(1)
    // ... and a signed-in read still plays it afterwards.
    const url = await pwa.getPinnedAudioBlobUrl(track, { isSignedIn: true })
    expect(typeof url).toBe('string')
    expect(url.startsWith('blob:')).toBe(true)
  })
})

// Item 19 — expired pins are no longer silently dropped: the bytes
// are deleted, but the entry moves to an expired list so Library can
// show "Expired — download again" instead of the pin vanishing.
describe('expired pins list (item 19)', () => {
  it('an expired pin read moves the entry to the expired list', async () => {
    const pwa = await loadPwa()
    const key = pwa.pinnedAudioKey(track)
    metaStore.set('nandha-pinned-meta', JSON.stringify([
      { url: key, trackId: track.id, title: track.titleEn, pinnedAt: Date.now() - 8 * DAY },
    ]))
    cacheEntries.add(key)
    expect(await pwa.getPinnedAudioBlobUrl(track, { isSignedIn: true })).toBeNull()
    expect(JSON.parse(metaStore.get('nandha-pinned-meta'))).toEqual([])
    const expired = await pwa.getExpiredPins()
    expect(expired).toHaveLength(1)
    expect(expired[0].trackId).toBe(track.id)
    expect(expired[0].title).toBe(track.titleEn)
    expect(typeof expired[0].expiredAt).toBe('number')
  })

  it('getPinnedTracks prunes expired pins into the expired list', async () => {
    const pwa = await loadPwa()
    const key = pwa.pinnedAudioKey(track)
    metaStore.set('nandha-pinned-meta', JSON.stringify([
      { url: key, trackId: track.id, title: track.titleEn, pinnedAt: Date.now() - 9 * DAY },
    ]))
    cacheEntries.add(key)
    expect(await pwa.getPinnedTracks()).toEqual([])
    expect(await pwa.getExpiredPins()).toHaveLength(1)
    // The expired bytes are gone.
    expect(cacheEntries.has(key)).toBe(false)
  })

  it('removeExpiredPin drops one expired entry', async () => {
    const pwa = await loadPwa()
    metaStore.set('nandha-pinned-expired', JSON.stringify([
      { trackId: track.id, title: track.titleEn, expiredAt: Date.now() },
      { trackId: 'other', title: 'Other', expiredAt: Date.now() },
    ]))
    await pwa.removeExpiredPin(track.id)
    expect((await pwa.getExpiredPins()).map((e) => e.trackId)).toEqual(['other'])
  })

  it('getExpiredPins starts empty', async () => {
    const pwa = await loadPwa()
    expect(await pwa.getExpiredPins()).toEqual([])
  })
})

// Item 19 — per-track sizes for the storage meter.
describe('pinned sizes + storage estimate (item 19)', () => {
  it('getPinnedSizes reads content-length when present', async () => {
    const pwa = await loadPwa()
    const key = pwa.pinnedAudioKey(track)
    metaStore.set('nandha-pinned-meta', JSON.stringify([
      { url: key, trackId: track.id, title: track.titleEn, pinnedAt: Date.now() },
    ]))
    cacheEntries.add(key)
    contentLengthByKey.set(key, '123456')
    blobSizeByKey.set(key, 999)
    expect(await pwa.getPinnedSizes()).toEqual([{ trackId: track.id, bytes: 123456 }])
  })

  it('getPinnedSizes falls back to the blob size without content-length', async () => {
    const pwa = await loadPwa()
    const key = pwa.pinnedAudioKey(track)
    metaStore.set('nandha-pinned-meta', JSON.stringify([
      { url: key, trackId: track.id, title: track.titleEn, pinnedAt: Date.now() },
    ]))
    cacheEntries.add(key)
    contentLengthByKey.set(key, null)
    blobSizeByKey.set(key, 777)
    expect(await pwa.getPinnedSizes()).toEqual([{ trackId: track.id, bytes: 777 }])
  })

  it('getPinnedSizes skips pins whose bytes are gone', async () => {
    const pwa = await loadPwa()
    metaStore.set('nandha-pinned-meta', JSON.stringify([
      { url: pwa.pinnedAudioKey(track), trackId: track.id, title: track.titleEn, pinnedAt: Date.now() },
    ]))
    expect(await pwa.getPinnedSizes()).toEqual([{ trackId: track.id, bytes: null }])
  })

  it('getStorageEstimate wraps navigator.storage.estimate', async () => {
    const pwa = await loadPwa()
    vi.stubGlobal('navigator', {
      storage: { estimate: async () => ({ usage: 12345, quota: 987654 }) },
    })
    expect(await pwa.getStorageEstimate()).toEqual({
      supported: true,
      used: 12345,
      quota: 987654,
    })
  })

  it('getStorageEstimate reports unsupported without the API', async () => {
    const pwa = await loadPwa()
    vi.stubGlobal('navigator', {})
    expect(await pwa.getStorageEstimate()).toEqual({
      supported: false,
      used: null,
      quota: null,
    })
  })
})

// Deployment update: an active tab must detect a new service worker,
// reload exactly once (loop-guarded across the reload), and snapshot
// playback position so the queue/track resume where they left off.
// Auth and queue already persist in localStorage and are untouched.
describe('deployment update reload (permanent gate)', () => {
  function stubUpdateEnv({ lastReloadAt = null } = {}) {
    const session = new Map(
      lastReloadAt == null ? [] : [['nandha-sw-update-reload-at', String(lastReloadAt)]],
    )
    const handlers = {}
    const registration = {
      scope: 'https://nandhamusic.pages.dev/',
      installing: null,
      addEventListener: vi.fn(),
      update: vi.fn(async () => {}),
    }
    const reload = vi.fn()
    metaStore.set('nandha-now-playing-id', track.id)
    vi.stubGlobal('sessionStorage', {
      getItem: (k) => (session.has(k) ? session.get(k) : null),
      setItem: (k, v) => session.set(k, String(v)),
      removeItem: (k) => session.delete(k),
    })
    vi.stubGlobal('navigator', {
      serviceWorker: {
        controller: { scriptURL: 'https://nandhamusic.pages.dev/sw.js' },
        register: vi.fn(async () => registration),
        addEventListener: (name, fn) => { handlers[name] = fn },
      },
    })
    vi.stubGlobal('window', {
      dispatchEvent: () => {},
      addEventListener: () => {},
      location: { reload },
      caches: globalThis.caches,
    })
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener: (name, fn) => { handlers[`document:${name}`] = fn },
      querySelector: () => ({ currentTime: 42, paused: false }),
    })
    return { handlers, registration, reload, session }
  }

  it('reloads once on controllerchange and snapshots playback position', async () => {
    const env = stubUpdateEnv()
    const pwa = await loadPwa()
    await pwa.registerServiceWorker()
    env.handlers.controllerchange()
    env.handlers.controllerchange()
    expect(env.reload).toHaveBeenCalledTimes(1)
    const resume = JSON.parse(env.session.get('nandha-update-resume'))
    expect(resume.trackId).toBe(track.id)
    expect(resume.position).toBe(42)
    expect(resume.wasPlaying).toBe(true)
    expect(pwa.readUpdateResume(track.id)).toBe(42)
    // One-shot: the snapshot is consumed, never replayed.
    expect(pwa.readUpdateResume(track.id)).toBe(0)
  })

  it('does not reload again within the loop-guard window after an update reload', async () => {
    const env = stubUpdateEnv({ lastReloadAt: Date.now() })
    const pwa = await loadPwa()
    await pwa.registerServiceWorker()
    env.handlers.controllerchange()
    expect(env.reload).not.toHaveBeenCalled()
  })

  it('checks for a new worker periodically and when the tab becomes visible', async () => {
    vi.useFakeTimers()
    try {
      const env = stubUpdateEnv()
      const pwa = await loadPwa()
      await pwa.registerServiceWorker()
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000)
      expect(env.registration.update).toHaveBeenCalledTimes(1)
      env.handlers['document:visibilitychange']()
      expect(env.registration.update).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })
})

// Review #9 — a pin belongs to the account that downloaded it. The
// next account on the device must neither play nor list it.
describe('pin owner gate (review #9)', () => {
  function seed(pwa, owner) {
    metaStore.set('nandha-pinned-meta', JSON.stringify([
      { url: pwa.pinnedAudioKey(track), trackId: track.id, title: track.titleEn, pinnedAt: Date.now(), ...(owner ? { owner } : {}) },
    ]))
    cacheEntries.add(pwa.pinnedAudioKey(track))
    // cache.keys() returns absolute URLs in a browser — getPinnedTracks
    // matches against those.
    cacheEntries.add(`http://localhost:5173${pwa.pinnedAudioKey(track)}`)
  }

  it('plays for the owner, refuses another signed-in user', async () => {
    const pwa = await loadPwa()
    seed(pwa, 'user-a')
    const mine = await pwa.getPinnedAudioBlobUrl(track, { isSignedIn: true, userId: 'user-a' })
    expect(typeof mine).toBe('string')
    expect(await pwa.getPinnedAudioBlobUrl(track, { isSignedIn: true, userId: 'user-b' })).toBeNull()
  })

  it('refuses an ownerless legacy pin once the user is known (fail closed)', async () => {
    const pwa = await loadPwa()
    seed(pwa, null)
    expect(await pwa.getPinnedAudioBlobUrl(track, { isSignedIn: true, userId: 'user-a' })).toBeNull()
  })

  it('uses the module owner when opts.userId is omitted', async () => {
    const pwa = await loadPwa()
    seed(pwa, 'user-a')
    pwa.setPinOwner('user-b')
    expect(await pwa.getPinnedAudioBlobUrl(track, { isSignedIn: true })).toBeNull()
    expect(await pwa.isTrackPinned(track)).toBe(false)
    expect(await pwa.getPinnedTracks()).toEqual([])
    pwa.setPinOwner('user-a')
    expect(await pwa.isTrackPinned(track)).toBe(true)
    expect((await pwa.getPinnedTracks()).map((m) => m.trackId)).toEqual([track.id])
  })

  it('cachePinnedTrack records the owner', async () => {
    const pwa = await loadPwa()
    vi.stubGlobal('fetch', async () => ({ ok: true, status: 200 }))
    vi.stubGlobal('CustomEvent', class {
      constructor(type, init) {
        this.type = type
        this.detail = init?.detail
      }
    })
    const res = await pwa.cachePinnedTrack(track, {
      playableUrl: 'https://example.test/signed.mp3',
      userId: 'user-a',
    })
    expect(res.ok).toBe(true)
    const meta = JSON.parse(metaStore.get('nandha-pinned-meta'))
    expect(meta[0].owner).toBe('user-a')
  })
})

describe('update banner hard refresh gate (21 Dec 2026)', () => {
  it('banner uses hardRefresh, clears shell caches, keeps audio', async () => {
    const { readFileSync } = await import('node:fs')
    const app = readFileSync(new URL('../../App.jsx', import.meta.url), 'utf8')
    const pwa = readFileSync(new URL('../pwa.js', import.meta.url), 'utf8')
    expect(app).toContain('hardRefreshForUpdate')
    expect(pwa).toContain('k !== AUDIO_CACHE')
    expect(pwa).toContain('r.unregister()')
  })
})

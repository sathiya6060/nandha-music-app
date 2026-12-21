/**
 * PWA helpers for Nandha Music.
 *
 * - registerServiceWorker(): registers /sw.js
 * - Native browser install prompt (not deferred: no custom Install UI)
 * - cachePinnedTrack(track) / getPinnedTracks() / clearAudioCache():
 *   user-pinned audio only, Cache API ('nandha-audio'), max 10 entries
 *   LRU, 7-day TTL, never evicts the currently playing track.
 *
 * The currently playing track id is read from localStorage
 * ('nandha-now-playing-id'), written by PlayerContext.
 *
 * Item 19 — offline downloads: pinning and pinned playback are
 * SIGNED-IN only (see getPinnedAudioBlobUrl's fail-closed gate and
 * PinButton). Expired pins move to a separate expired list
 * ('nandha-pinned-expired') instead of vanishing, so Library can
 * show "Expired — download again".
 */
import { PIN_TTL_MS, isPinExpired, splitPins } from './offline.js'
import { reportError } from './monitoring.js'

const AUDIO_CACHE = 'nandha-audio-v2'
const MAX_PINNED = 10
const META_KEY = 'nandha-pinned-meta'
const EXPIRED_META_KEY = 'nandha-pinned-expired'
const MAX_EXPIRED = 50
const NOW_PLAYING_KEY = 'nandha-now-playing-id'
// Deployment update (permanent gate): an active tab checks for a new
// worker every 5 minutes and on becoming visible; when the new worker
// takes control the tab reloads exactly once. The sessionStorage
// timestamp guards against a reload loop across that reload, and the
// playback snapshot lets PlayerContext resume the same track/position.
// Auth and queue persist in localStorage and are never touched here.
const UPDATE_RELOAD_KEY = 'nandha-sw-update-reload-at'
const UPDATE_RESUME_KEY = 'nandha-update-resume'
const UPDATE_CHECK_MS = 5 * 60 * 1000
const UPDATE_RELOAD_GUARD_MS = 60 * 1000
const UPDATE_RESUME_MAX_AGE_MS = 10 * 60 * 1000

function snapshotPlaybackForUpdate() {
  try {
    const audio = document.querySelector('audio')
    const trackId = localStorage.getItem(NOW_PLAYING_KEY)
    if (!audio || !trackId) return
    sessionStorage.setItem(UPDATE_RESUME_KEY, JSON.stringify({
      trackId,
      position: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
      wasPlaying: !audio.paused,
      savedAt: Date.now(),
    }))
  } catch {
    /* storage unavailable — queue/auth still persist in localStorage */
  }
}

/**
 * One-shot read of the deployment-update playback snapshot.
 * Returns the saved position in seconds for `trackId`, or 0.
 */
export function readUpdateResume(trackId) {
  try {
    const raw = sessionStorage.getItem(UPDATE_RESUME_KEY)
    sessionStorage.removeItem(UPDATE_RESUME_KEY)
    if (!raw) return 0
    const saved = JSON.parse(raw)
    if (String(saved?.trackId) !== String(trackId)) return 0
    if (!Number.isFinite(saved.savedAt) || Date.now() - saved.savedAt > UPDATE_RESUME_MAX_AGE_MS) return 0
    return Number.isFinite(saved.position) && saved.position > 0 ? saved.position : 0
  } catch {
    return 0
  }
}

function readMeta() {
  try {
    const raw = localStorage.getItem(META_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeMeta(list) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(list))
  } catch {
    /* storage unavailable — cache still works, metadata is best-effort */
  }
}

/* ------------------------------------------------------------------ */
/* Pin ownership (review #9)                                           */
/* ------------------------------------------------------------------ */

// SECURITY FIX (review #9): a pin used to be playable by ANY signed-in
// account on the device — the session could end without an in-memory
// user->guest transition (token revoked while the app was closed), so
// the previous user's full songs stayed and the next account played
// them. Each pin entry now records its owner's user id, and playback /
// listing refuse entries whose owner is not the current user.
//
// pinOwner: undefined = owner unknown (legacy callers that never set
// it — no owner filtering, old behaviour); null = guest; string = the
// signed-in user id. PlayerProvider keeps it in sync with the session.
let pinOwner

/** Set the current pin owner (signed-in user id, or null for a guest).
 *  Idempotent; notifies pin listeners (Library / PinButton) when the
 *  owner changes so they re-list for the new identity. */
export function setPinOwner(userId) {
  const next = userId === undefined ? undefined : userId || null
  if (next === pinOwner) return
  pinOwner = next
  // Deferred: PlayerProvider calls this during render, and the
  // listeners set state in other components.
  setTimeout(() => {
    try {
      window.dispatchEvent(new CustomEvent('nandha-pinned-changed', { detail: { owner: true } }))
    } catch {
      /* no window (SSR / tests) */
    }
  }, 0)
}

/** The owner to check against: an explicit opts.userId wins, else the
 *  module owner. undefined = unknown (no owner check). */
function effectiveOwner(opts) {
  if (opts && opts.userId !== undefined) return opts.userId || null
  return pinOwner
}

/** May `owner` (see effectiveOwner) use this pin entry? Fail closed when
 *  the owner is known: a missing entry or an ownerless legacy entry is
 *  refused (it cannot be proven to belong to this user). */
function ownsPin(entry, owner) {
  if (owner === undefined) return true
  return Boolean(owner) && Boolean(entry) && entry.owner === owner
}

function getNowPlayingId() {
  try {
    return localStorage.getItem(NOW_PLAYING_KEY)
  } catch {
    return null
  }
}

/* ------------------------------------------------------------------ */
/* Expired pins (item 19)                                              */
/* ------------------------------------------------------------------ */

/** Read the expired-pin list (newest first). */
function readExpired() {
  try {
    const raw = localStorage.getItem(EXPIRED_META_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeExpired(list) {
  try {
    localStorage.setItem(EXPIRED_META_KEY, JSON.stringify(list))
  } catch {
    /* storage unavailable — the expired list is best-effort */
  }
}

/**
 * Move a live pin entry to the expired list (bytes already deleted
 * by the caller). Deduplicated by trackId, newest first, capped.
 */
function moveEntryToExpired(entry) {
  if (!entry || entry.trackId == null) return
  const list = readExpired().filter((m) => String(m.trackId) !== String(entry.trackId))
  list.unshift({
    trackId: entry.trackId,
    title: entry.title || '',
    expiredAt: Date.now(),
  })
  writeExpired(list.slice(0, MAX_EXPIRED))
}

/** Drop one track from the expired list (re-downloaded or removed). */
function removeExpiredEntry(trackId) {
  if (trackId == null) return
  writeExpired(readExpired().filter((m) => String(m.trackId) !== String(trackId)))
}

/** Resolve the best audio URL for a track (128 path — Task 3: the
 *  320 option is removed, one quality only). */
function audioUrlFor(track) {
  if (!track) return null
  return track.audio128 || track.audio320 || null
}

export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    return { ok: false, reason: 'service-worker-unsupported' }
  }
  try {
    const registration = await navigator.serviceWorker.register('/sw.js')

    // Item 19 — Background Sync: when the worker's `sync` event
    // fires for 'nandha-play-flush' it posts 'nandha-flush-plays'
    // to this page; flush the durable play queue then. The dynamic
    // import keeps pwa.js free of a static cache.js cycle.
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event?.data?.type === 'nandha-flush-plays') {
        import('./cache.js')
          .then((m) => m.flushPlays())
          .catch(() => {})
      }
    })

    // Deploy freshness: when a NEW worker installs while an old one is
    // already controlling the page, reload ONCE so the fresh shell/chunks
    // take over instead of the stale cache. The flag guards against a
    // reload loop. `hadController` is captured BEFORE the new worker
    // takes over — controllerchange also fires on first install, when
    // there was no previous controller, and must NOT reload then.
    let reloading = false
    const hadController = Boolean(navigator.serviceWorker.controller)
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return
      try {
        const last = Number(sessionStorage.getItem(UPDATE_RELOAD_KEY))
        if (Number.isFinite(last) && Date.now() - last < UPDATE_RELOAD_GUARD_MS) return
        sessionStorage.setItem(UPDATE_RELOAD_KEY, String(Date.now()))
      } catch {
        /* sessionStorage unavailable — in-memory flag still guards */
      }
      reloading = true
      snapshotPlaybackForUpdate()
      window.location.reload()
    })
    // Detect deployments in a long-lived tab: browsers only check for
    // a new worker on navigation (and ~daily), so poll + check on
    // becoming visible. update() is a no-op when nothing changed.
    const checkForUpdate = () => {
      registration.update().catch(() => {})
    }
    setInterval(checkForUpdate, UPDATE_CHECK_MS)
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkForUpdate()
      })
    }
    registration.addEventListener('updatefound', () => {
      const newWorker = registration.installing
      if (!newWorker) return
      newWorker.addEventListener('statechange', () => {
        if (
          newWorker.state === 'installed' &&
          navigator.serviceWorker.controller
        ) {
          // The new worker calls skipWaiting() on install, so it takes
          // over and the controllerchange handler above reloads once.
          // Zero-console gate: no production console output here.
        }
      })
    })

    return { ok: true, scope: registration.scope, registration }
  } catch (err) {
    reportError(err, { source: 'pwa' })
    return { ok: false, reason: String(err?.message || err) }
  }
}

/* ------------------------------------------------------------------ */
/* Installability                                                      */
/* ------------------------------------------------------------------ */

// There is no custom Install button in the UI. Do not call
// preventDefault() on beforeinstallprompt and then never prompt():
// Chrome logs a console info message and the native install banner
// is suppressed. Leaving the event alone preserves the browser's
// own install UX and keeps the console clean. These exports remain
// as a stable no-op API for any future custom install UI, which must
// only defer the event when it can actually show that UI.
export function isInstallable() {
  return false
}

export function onInstallPrompt() {
  return () => {}
}

export async function promptInstall() {
  return false
}

/* ------------------------------------------------------------------ */
/* Pinned audio (Cache API)                                            */
/* ------------------------------------------------------------------ */

/**
 * Pin a track's audio for offline playback.
 * Returns { ok, reason? }. Never pins sample tracks (no audio) and never
 * evicts the currently playing track.
 *
 * opts.playableUrl (Spotify batch, 27 Nov 2026): the real track's
 * audio fields are private Storage paths, not fetchable URLs — the
 * caller resolves the playable (signed) URL first and passes it here.
 * The response is then stored under a STABLE same-origin key
 * (pinnedAudioKey) because the signed URL changes on every mint
 * (300 s expiry) and can never be the cache key. Without
 * opts.playableUrl the original behaviour is unchanged: the track's
 * own audio URL is fetched and cached under that URL.
 */
export async function cachePinnedTrack(track, opts = {}) {
  if (!track) return { ok: false, reason: 'no-track' }
  const playableUrl = opts.playableUrl || null
  const url = playableUrl || audioUrlFor(track)
  if (!url) return { ok: false, reason: 'sample-track-no-audio' }
  if (!('caches' in window)) {
    return { ok: false, reason: 'cache-api-unsupported' }
  }
  // Stable key for signed audio; the track's own URL otherwise.
  const key = playableUrl ? pinnedAudioKey(track) : url
  const nowPlayingId = opts.currentTrackId || getNowPlayingId()
  // Review #9: the pin records who downloaded it.
  const owner = effectiveOwner(opts)
  try {
    const cache = await caches.open(AUDIO_CACHE)
    const already = await cache.match(key)
    // One meta entry per track, however it was pinned.
    const meta = readMeta().filter((m) => String(m.trackId) !== String(track.id))
    const now = Date.now()

    if (!already) {
      const response = await fetch(url)
      if (!response.ok) {
        return { ok: false, reason: `fetch-failed-${response.status}` }
      }
      // Drop expired entries first, then enforce the 50-entry LRU cap.
      const live = meta.filter((m) => now - m.pinnedAt < PIN_TTL_MS)
      const evictable = live.filter((m) => String(m.trackId) !== String(nowPlayingId))
      while (live.length >= MAX_PINNED && evictable.length > 0) {
        const oldest = evictable.shift()
        const idx = live.indexOf(oldest)
        if (idx >= 0) live.splice(idx, 1)
        await cache.delete(oldest.url)
      }
      await cache.put(key, response)
      live.push({
        url: key,
        trackId: track.id,
        title: track.titleEn || track.titleTa || '',
        pinnedAt: now,
        ...(owner ? { owner } : {}),
      })
      writeMeta(live)
    } else {
      // Refresh the pin timestamp (touch = most recently used).
      meta.push({
        url: key,
        trackId: track.id,
        title: track.titleEn || track.titleTa || '',
        pinnedAt: now,
        ...(owner ? { owner } : {}),
      })
      writeMeta(meta)
    }
    // Item 19: a re-download clears the expired entry for this track.
    removeExpiredEntry(track.id)
    // Notify Library / pin toggles (same pattern as hiddenTracks).
    window.dispatchEvent(new CustomEvent('nandha-pinned-changed', { detail: { trackId: track.id, pinned: true } }))
    return { ok: true }
  } catch (err) {
    return { ok: false, reason: String(err?.message || err) }
  }
}

/**
 * Stable same-origin cache key for a pinned track. The signed audio
 * URL changes on every mint, so the playable URL itself can never be
 * the key — this key is what isTrackPinned / unpin / offline playback
 * all use. (The service worker also serves audio requests from this
 * cache by destination, so the key works there too.)
 */
export function pinnedAudioKey(track) {
  if (!track) return null
  return `/pinned-audio/${encodeURIComponent(String(track.id))}.mp3`
}

/** Is this pin entry expired (7-day TTL)? Shared with offline.js. */
function isExpired(entry, now = Date.now()) {
  return isPinExpired(entry, now)
}

/**
 * Blob URL for a pinned track's cached audio (offline playback), or null.
 *
 * Item 19 — SIGNED-IN GATE, fail-closed: opts.isSignedIn must be
 * explicitly true (PlayerContext passes !guestRef.current). A
 * signed-out user never gets the bytes — the pin is NOT deleted, so
 * signing back in restores playback. A caller that forgets the flag
 * gets null, never audio.
 *
 * Review #9 — OWNER GATE: opts.userId (the signed-in user id) must match
 * the owner recorded on the pin. When opts.userId is omitted the module
 * owner set by setPinOwner is used (old callers keep working).
 */
export async function getPinnedAudioBlobUrl(track, opts = {}) {
  if (!track || !('caches' in window)) return null
  if (opts.isSignedIn !== true) return null
  // H16: the 7-day TTL was enforced when LISTING pins but never on
  // READ — an expired pin kept playing forever. Enforce it here and
  // delete the expired cache entry + meta so it never serves again.
  // Item 19: the entry moves to the expired list (not silently
  // dropped) so Library can offer a re-download.
  const meta = readMeta()
  const entry = meta.find((m) => String(m.trackId) === String(track.id))
  if (isExpired(entry)) {
    try {
      const cache = await caches.open(AUDIO_CACHE)
      await cache.delete(pinnedAudioKey(track))
      if (entry?.url) await cache.delete(entry.url)
    } catch {
      /* cache cleanup is best-effort */
    }
    if (entry) {
      writeMeta(meta.filter((m) => m !== entry))
      moveEntryToExpired(entry)
    }
    return null
  }
  // Review #9: another account's pin (or an ownerless legacy pin) never
  // plays for this user.
  if (!ownsPin(entry, effectiveOwner(opts))) return null
  try {
    const cache = await caches.open(AUDIO_CACHE)
    const res = await cache.match(pinnedAudioKey(track))
    if (!res) return null
    const blob = await res.blob()
    return URL.createObjectURL(blob)
  } catch {
    return null
  }
}

/** List pinned tracks (newest first), pruning expired / missing entries.
 *  Review #9: only the current owner's pins are listed (opts.userId, or
 *  the module owner set by setPinOwner). */
export async function getPinnedTracks(opts = {}) {
  const owner = effectiveOwner(opts)
  const mine = (list) => list.filter((m) => ownsPin(m, owner))
  if (!('caches' in window)) return []
  const now = Date.now()
  const meta = readMeta()
  // Item 19: expired pins move to the expired list (bytes deleted)
  // instead of vanishing silently, so Library can offer a re-download.
  const { live, expired } = splitPins(meta, now)
  if (expired.length > 0) {
    writeMeta(live)
    expired.forEach(moveEntryToExpired)
    try {
      const cache = await caches.open(AUDIO_CACHE)
      await Promise.all(
        expired.map((m) => cache.delete(m.url).catch(() => {})),
      )
    } catch {
      /* cache cleanup is best-effort */
    }
  }
  try {
    const cache = await caches.open(AUDIO_CACHE)
    const keys = await cache.keys()
    const cachedUrls = new Set(keys.map((r) => r.url))
    const present = live.filter((m) => cachedUrls.has(new URL(m.url, location.origin).href))
    if (present.length !== live.length) writeMeta(present)
    return mine(present).sort((a, b) => b.pinnedAt - a.pinnedAt)
  } catch {
    return mine(live).sort((a, b) => b.pinnedAt - a.pinnedAt)
  }
}

/** List expired pins (newest first) — bytes already deleted. */
export async function getExpiredPins() {
  return [...readExpired()].sort((a, b) => (b.expiredAt || 0) - (a.expiredAt || 0))
}

/** Drop one track from the expired list. */
export async function removeExpiredPin(trackId) {
  removeExpiredEntry(trackId)
}

/**
 * Per-track sizes for the storage meter: [{ trackId, bytes }].
 * Prefers the response's content-length; falls back to the blob
 * size when the header is absent. bytes is null when the cached
 * response itself is gone.
 */
export async function getPinnedSizes(opts = {}) {
  if (!('caches' in window)) return []
  const owner = effectiveOwner(opts)
  const live = readMeta().filter((m) => !isExpired(m) && ownsPin(m, owner))
  try {
    const cache = await caches.open(AUDIO_CACHE)
    const sizes = []
    for (const entry of live) {
      const res = await cache.match(entry.url)
      if (!res) {
        sizes.push({ trackId: entry.trackId, bytes: null })
        continue
      }
      const header = res.headers?.get?.('content-length')
      const fromHeader = header != null ? Number(header) : Number.NaN
      if (Number.isFinite(fromHeader) && fromHeader >= 0) {
        sizes.push({ trackId: entry.trackId, bytes: fromHeader })
        continue
      }
      try {
        const blob = await res.blob()
        sizes.push({ trackId: entry.trackId, bytes: blob.size })
      } catch {
        sizes.push({ trackId: entry.trackId, bytes: null })
      }
    }
    return sizes
  } catch {
    return live.map((entry) => ({ trackId: entry.trackId, bytes: null }))
  }
}

/**
 * Device storage estimate (navigator.storage.estimate): { supported,
 * used, quota } in bytes. quota is null when the browser does not
 * report one. Never throws.
 */
export async function getStorageEstimate() {
  try {
    if (
      typeof navigator === 'undefined' ||
      !navigator.storage ||
      typeof navigator.storage.estimate !== 'function'
    ) {
      return { supported: false, used: null, quota: null }
    }
    const estimate = await navigator.storage.estimate()
    return {
      supported: true,
      used: typeof estimate.usage === 'number' ? estimate.usage : 0,
      quota: typeof estimate.quota === 'number' ? estimate.quota : null,
    }
  } catch {
    return { supported: false, used: null, quota: null }
  }
}

/** Remove one pinned track from the audio cache. */
export async function unpinTrack(track) {
  if (!track || !('caches' in window)) return false
  const url = audioUrlFor(track)
  const key = pinnedAudioKey(track)
  // Item 19: a track cannot be both pinned and expired.
  removeExpiredEntry(track.id)
  try {
    const cache = await caches.open(AUDIO_CACHE)
    const deletedKey = await cache.delete(key)
    const deletedUrl = url ? await cache.delete(url) : false
    writeMeta(
      readMeta().filter(
        (m) => m.url !== key && m.url !== url && String(m.trackId) !== String(track.id),
      ),
    )
    window.dispatchEvent(new CustomEvent('nandha-pinned-changed', { detail: { trackId: track.id, pinned: false } }))
    return deletedKey || deletedUrl
  } catch {
    return false
  }
}

/** Is this track's audio already pinned? (Stable key first, then the
 *  legacy URL form for pins made before the stable key existed.)
 *  H16: expired pins (7-day TTL) no longer count as pinned. */
export async function isTrackPinned(track, opts = {}) {
  if (!track || !('caches' in window)) return false
  const entry = readMeta().find((m) => String(m.trackId) === String(track.id))
  if (isExpired(entry)) return false
  // Review #9: another account's pin does not count as pinned here.
  if (!ownsPin(entry, effectiveOwner(opts))) return false
  try {
    const cache = await caches.open(AUDIO_CACHE)
    if (await cache.match(pinnedAudioKey(track))) return true
    const url = audioUrlFor(track)
    return Boolean(url && (await cache.match(url)))
  } catch {
    return false
  }
}

/** Clear the whole pinned-audio cache (keeps the currently playing track
 *  in memory only — the audio element keeps playing from its buffer). */
export async function clearAudioCache() {
  if (!('caches' in window)) return { ok: false, reason: 'cache-api-unsupported' }
  try {
    await caches.delete(AUDIO_CACHE)
    writeMeta([])
    writeExpired([])
    window.dispatchEvent(new CustomEvent('nandha-pinned-changed', { detail: { cleared: true } }))
    return { ok: true }
  } catch (err) {
    return { ok: false, reason: String(err?.message || err) }
  }
}

/** Hard refresh for update banner: plain reload can serve stale SW
 *  shell. Clear shell caches (keep pinned audio), unregister SW,
 *  snapshot playback, reload. Auth/queue in localStorage untouched. */
export async function hardRefreshForUpdate() {
  snapshotPlaybackForUpdate()
  try {
    if ('caches' in window) {
      const keys = await caches.keys()
      await Promise.all(keys.filter((k) => k !== AUDIO_CACHE).map((k) => caches.delete(k)))
    }
  } catch { /* best effort */ }
  try {
    const regs = await navigator.serviceWorker?.getRegistrations?.()
    await Promise.all((regs || []).map((r) => r.unregister()))
  } catch { /* best effort */ }
  window.location.reload()
}

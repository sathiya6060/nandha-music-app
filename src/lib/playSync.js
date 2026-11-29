// Durable play queue + Background Sync (item 19).
//
// The in-memory play buffer in cache.js is lost when the tab closes
// mid-offline-session. This module keeps the SAME counts in
// localStorage, so a play recorded while offline survives a reload
// and flushes when connectivity returns:
//
//   - registerPlaySync(flushFn): Background Sync API
//     ('nandha-play-flush') when the browser has SyncManager;
//     otherwise an 'online' event listener calls flushFn.
//     The service worker's `sync` handler (public/sw.js) wakes the
//     page with a 'nandha-flush-plays' message, which
//     registerServiceWorker() (pwa.js) forwards to flushPlays().
//   - The flush itself still lives in cache.js flushPlays(), which
//     merges this queue with the in-memory buffer and inserts one
//     batch into play_events.
//
// Queue shape: [{ trackId, count, queuedAt }], oldest first, capped
// at MAX_QUEUED_PLAYS (oldest dropped). Entries are keyed by the UI
// track id (slug); flushPlays resolves slugs to DB uuids, exactly
// like the in-memory buffer, and drops unresolvable rows.
export const PLAY_QUEUE_KEY = 'nandha-play-queue-v1'
export const MAX_QUEUED_PLAYS = 200
export const PLAY_SYNC_TAG = 'nandha-play-flush'

let onlineListenerAttached = false

function lsAvailable() {
  try {
    return typeof localStorage !== 'undefined' && localStorage !== null
  } catch {
    return false
  }
}

// In-memory fallback when localStorage is unavailable (node tests,
// private mode): the same queue shape, same cap, lost on reload —
// strictly better than dropping the plays outright. Once a
// localStorage write fails (e.g. quota), the flag sticks for the
// session and the memory copy becomes the live queue.
let memoryQueue = []
let storageFailed = false

function cloneQueue(queue) {
  return queue.map((e) => ({ ...e }))
}

/** Read the durable queue (oldest first); corrupt storage reads as empty. */
export function readPlayQueue() {
  if (!lsAvailable() || storageFailed) return cloneQueue(memoryQueue)
  try {
    const raw = localStorage.getItem(PLAY_QUEUE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (e) => e && typeof e.trackId === 'string' && e.trackId.length > 0,
    )
  } catch {
    return []
  }
}

/** Persist the queue (replaces it wholesale). */
export function savePlayQueue(queue) {
  const next = cloneQueue(queue || [])
  if (!lsAvailable() || storageFailed) {
    memoryQueue = next
    return
  }
  try {
    localStorage.setItem(PLAY_QUEUE_KEY, JSON.stringify(next))
  } catch {
    /* storage write failed — the memory copy is the live queue now */
    storageFailed = true
    memoryQueue = next
  }
}

/** Merge new plays into the durable queue (counts add per track). */
export function enqueuePlays(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return
  const queue = readPlayQueue()
  const now = Date.now()
  for (const entry of entries) {
    const trackId = entry?.trackId
    const count = Number(entry?.count)
    if (!trackId || typeof trackId !== 'string' || !Number.isFinite(count) || count <= 0) {
      continue
    }
    const existing = queue.find((e) => e.trackId === trackId)
    if (existing) existing.count += count
    else queue.push({ trackId, count, queuedAt: now })
  }
  // Cap: drop the oldest entries (the queue is oldest-first).
  while (queue.length > MAX_QUEUED_PLAYS) queue.shift()
  savePlayQueue(queue)
}

/** Remove every queued play. */
export function clearPlayQueue() {
  memoryQueue = []
  if (!lsAvailable()) return
  try {
    localStorage.removeItem(PLAY_QUEUE_KEY)
  } catch {
    /* ignore */
  }
}

/**
 * Remove the queued plays whose trackId is in `trackIds` and whose
 * queuedAt is at most `queuedBefore` (default: all). The cutoff is
 * what keeps a play recorded DURING a flush (same track, merged
 * into a newer entry) from being dropped with the batch under
 * attempt — a merged entry keeps its ORIGINAL queuedAt, so a
 * same-track play that lands mid-flush is only dropped if it was
 * already in the attempted batch.
 */
export function dropPlayQueueEntries(trackIds, queuedBefore = Number.POSITIVE_INFINITY) {
  if (!trackIds || trackIds.size === 0) return
  savePlayQueue(
    readPlayQueue().filter(
      (e) => !trackIds.has(e.trackId) || e.queuedAt > queuedBefore,
    ),
  )
}

/**
 * Arm the reconnect flush. Returns which mechanism was armed:
 * 'background-sync' when SyncManager registered the tag,
 * 'online-fallback' when only the window 'online' listener could be
 * attached, 'unsupported' when there is no window/navigator (node).
 * Idempotent: the online listener is attached at most once per page.
 */
export async function registerPlaySync(flushFn) {
  const hasWindow = typeof window !== 'undefined' && window !== null
  const hasNavigator = typeof navigator !== 'undefined' && navigator !== null
  if (hasWindow && hasNavigator && 'SyncManager' in window && 'serviceWorker' in navigator) {
    try {
      const registration = await navigator.serviceWorker.ready
      await registration.sync.register(PLAY_SYNC_TAG)
      return { ok: true, method: 'background-sync' }
    } catch {
      /* fall through to the online listener */
    }
  }
  if (hasWindow && typeof window.addEventListener === 'function') {
    if (!onlineListenerAttached) {
      onlineListenerAttached = true
      window.addEventListener('online', () => {
        try {
          const result = flushFn?.()
          if (result && typeof result.catch === 'function') result.catch(() => {})
        } catch {
          /* a failed flush retries on the next reconnect */
        }
      })
    }
    return { ok: true, method: 'online-fallback' }
  }
  return { ok: false, method: 'unsupported' }
}

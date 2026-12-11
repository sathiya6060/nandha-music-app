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
// Queue shape: [{ trackId, count, queuedAt, attempts, nextRetryAt }],
// oldest first, capped at MAX_QUEUED_PLAYS (oldest dropped). Entries
// are keyed by the UI track id (slug); flushPlays resolves slugs to
// DB uuids, exactly like the in-memory buffer, and drops
// unresolvable rows.
//
// Task 1 (30 Nov 2026) — bounded retry: a failed flush no longer
// retries forever. Each entry carries `attempts` (failed flushes
// for this entry) and `nextRetryAt` (epoch ms before which it must
// NOT be retried). After a failed attempt the entry backs off
// (playFlushBackoffMs: 1m, 2m, 4m, 8m, capped at 15m); after
// MAX_FLUSH_ATTEMPTS failed attempts it is dropped — loudly
// (reportError in flushPlays), never silently. Entries written
// by older app versions lack both fields and read as attempts 0,
// nextRetryAt 0 (immediately due).
export const PLAY_QUEUE_KEY = 'nandha-play-queue-v1'
export const MAX_QUEUED_PLAYS = 200
export const PLAY_SYNC_TAG = 'nandha-play-flush'

// Task 1: a failed play is retried at most this many times, with
// exponential backoff between attempts, then dropped (with a
// warning). Without the cap, a permanently failing event — e.g.
// the pre-015 trigger error — retried forever on every flush.
export const MAX_FLUSH_ATTEMPTS = 5
const MAX_BACKOFF_MS = 15 * 60 * 1000 // 15 min

/** Delay before the next retry after `attempts` failed attempts. */
export function playFlushBackoffMs(attempts) {
  const step = Math.max(1, Math.floor(attempts) || 1)
  return Math.min(2 ** (step - 1) * 60 * 1000, MAX_BACKOFF_MS)
}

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
  // Normalise Task 1 retry fields: rows written by older app
  // versions lack them and read as attempts 0, nextRetryAt 0
  // (immediately due, exactly as before Task 1).
  return queue.map((e) => ({
    ...e,
    attempts: Number.isFinite(e.attempts) ? e.attempts : 0,
    nextRetryAt: Number.isFinite(e.nextRetryAt) ? e.nextRetryAt : 0,
  }))
}

/** Read the durable queue (oldest first); corrupt storage reads as empty. */
export function readPlayQueue() {
  if (!lsAvailable() || storageFailed) return cloneQueue(memoryQueue)
  try {
    const raw = localStorage.getItem(PLAY_QUEUE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    if (!Array.isArray(parsed)) return []
    return cloneQueue(
      parsed.filter(
        (e) => e && typeof e.trackId === 'string' && e.trackId.length > 0,
      ),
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

/** Merge new plays into the durable queue (counts add per track).
 * Merging into an entry in backoff keeps its attempts/nextRetryAt —
 * the fresh play rides the same backoff instead of resetting it. */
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
    else queue.push({ trackId, count, queuedAt: now, attempts: 0, nextRetryAt: 0 })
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
 * Task 1 — record a failed flush attempt for the given entries.
 * Each matching entry's `attempts` rises by one and its
 * `nextRetryAt` moves to now + the backoff for that attempt, so
 * the next flush skips it until then. An entry that reaches
 * MAX_FLUSH_ATTEMPTS is REMOVED (the caller must log the drop —
 * a failed play must never disappear silently). Returns which
 * trackIds were kept for a later retry and which were dropped.
 * Matching uses the same (trackId, queuedAt <= queuedBefore)
 * rule as dropPlayQueueEntries, so a play recorded mid-flush
 * is never charged with the attempt.
 */
export function markPlayFlushFailed(trackIds, queuedBefore, nowMs) {
  const retried = []
  const dropped = []
  if (!trackIds || trackIds.size === 0) return { retried, dropped }
  const next = []
  for (const entry of readPlayQueue()) {
    if (!trackIds.has(entry.trackId) || entry.queuedAt > queuedBefore) {
      next.push(entry)
      continue
    }
    const attempts = (entry.attempts ?? 0) + 1
    if (attempts >= MAX_FLUSH_ATTEMPTS) {
      dropped.push(entry.trackId)
      continue
    }
    retried.push(entry.trackId)
    next.push({
      ...entry,
      attempts,
      nextRetryAt: nowMs + playFlushBackoffMs(attempts),
    })
  }
  savePlayQueue(next)
  return { retried, dropped }
}

/**
 * Arm the reconnect flush. Returns which mechanism was armed:
 * 'background-sync' when SyncManager registered the tag,
 * 'online-fallback' when only the window 'online' listener could be
 * attached, 'unsupported' when there is no window/navigator (node).
 *
 * Review #15: call this on EVERY counted play — a Background Sync tag
 * is used up once the worker's `sync` event fires, so it must be
 * registered again for the next offline period (register is
 * idempotent per tag while pending). The 'online' listener is now
 * attached on the Background Sync path too (a fallback for when the
 * tag has fired or the worker is not running); it is still attached at
 * most once per page.
 */
function attachOnlineFallback(flushFn) {
  if (onlineListenerAttached) return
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

export async function registerPlaySync(flushFn) {
  const hasWindow = typeof window !== 'undefined' && window !== null
  const hasNavigator = typeof navigator !== 'undefined' && navigator !== null
  const canListen = hasWindow && typeof window.addEventListener === 'function'
  if (hasWindow && hasNavigator && 'SyncManager' in window && 'serviceWorker' in navigator) {
    try {
      const registration = await navigator.serviceWorker.ready
      await registration.sync.register(PLAY_SYNC_TAG)
      if (canListen) attachOnlineFallback(flushFn)
      return { ok: true, method: 'background-sync' }
    } catch {
      /* fall through to the online listener */
    }
  }
  if (canListen) {
    attachOnlineFallback(flushFn)
    return { ok: true, method: 'online-fallback' }
  }
  return { ok: false, method: 'unsupported' }
}

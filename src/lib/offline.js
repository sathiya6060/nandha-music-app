// Offline helpers (item 19) — pure logic for pinned-track downloads,
// the storage meter and pin expiry. No DOM, no Cache API here: the
// callers (pwa.js / OfflineStorage) supply plain data, so these
// functions are unit-testable in node.
//
// Expiry policy (documented in docs/offline.md): a pin lives 7 days
// from the moment it was downloaded. The signed audio URL used to
// FETCH the bytes lives only 300 s, but the stored BYTES are what
// expire — after 7 days the bytes are deleted and the pin moves to
// the expired list, where the user can download again (which mints a
// fresh signed URL). A signed-in user playing a pin while ONLINE
// always re-mints; offline playback uses the stored bytes inside
// the 7-day window only.
export const PIN_TTL_DAYS = 7
export const PIN_TTL_MS = PIN_TTL_DAYS * 24 * 60 * 60 * 1000

/** Human-readable byte size: '0 B', '512 B', '1.5 KB', '3.2 MB', '1.5 GB'. */
export function formatBytes(bytes) {
  const n = Number(bytes)
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  if (n < 1024) return `${Math.floor(n)} B`
  if (n < 1024 * 1024) return `${trimDecimal(n / 1024)} KB`
  if (n < 1024 * 1024 * 1024) return `${trimDecimal(n / (1024 * 1024))} MB`
  return `${trimDecimal(n / (1024 * 1024 * 1024))} GB`
}

function trimDecimal(value) {
  const rounded = Math.round(value * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

/** True when a pin entry is expired (or has no usable pinnedAt). */
export function isPinExpired(entry, now = Date.now()) {
  if (!entry || typeof entry.pinnedAt !== 'number') return true
  return now - entry.pinnedAt >= PIN_TTL_MS
}

/** Epoch ms when a pin expires, or null when the entry has no pinnedAt. */
export function pinExpiresAt(entry) {
  if (!entry || typeof entry.pinnedAt !== 'number') return null
  return entry.pinnedAt + PIN_TTL_MS
}

/** Split pin meta into live vs expired entries. */
export function splitPins(meta, now = Date.now()) {
  if (!Array.isArray(meta)) return { live: [], expired: [] }
  const live = []
  const expired = []
  for (const entry of meta) {
    if (isPinExpired(entry, now)) expired.push(entry)
    else live.push(entry)
  }
  return { live, expired }
}

/** Whole-percent storage use, or null when the quota is unknown. */
export function storageUsagePercent(used, quota) {
  if (!Number.isFinite(used) || !Number.isFinite(quota) || quota <= 0) return null
  return Math.round((used / quota) * 100)
}

/** Total bytes across per-track sizes; unknown (null) sizes count as 0. */
export function sumPinSizes(sizes) {
  if (!Array.isArray(sizes)) return 0
  let total = 0
  for (const entry of sizes) {
    const bytes = Number(entry?.bytes)
    if (Number.isFinite(bytes) && bytes > 0) total += bytes
  }
  return total
}

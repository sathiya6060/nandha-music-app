// Liked-track helpers + duration formatting (item 10, 29 Nov 2026):
// moved verbatim out of components/TrackRow.jsx, which must only
// export the TrackRow component (react/only-export-components).
// TrackRow, Library, Discover and the trackRow test import from here.

const LIKED_KEY = 'nandha-liked'

/** @returns {Set<string>} */
export function getLikedIds() {
  try {
    const raw = localStorage.getItem(LIKED_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(parsed) ? parsed : [])
  } catch {
    return new Set()
  }
}

/** @param {string} trackId @returns {boolean} */
export function isLiked(trackId) {
  return getLikedIds().has(trackId)
}

/** @param {string} trackId @returns {boolean} */
export function toggleLiked(trackId) {
  const liked = getLikedIds()
  const nowLiked = !liked.has(trackId)
  if (nowLiked) liked.add(trackId)
  else liked.delete(trackId)
  try {
    localStorage.setItem(LIKED_KEY, JSON.stringify([...liked]))
  } catch {
    // storage unavailable (private mode) — like state stays in memory only
  }
  window.dispatchEvent(new CustomEvent('nandha-liked-changed', { detail: { trackId, liked: nowLiked } }))
  return nowLiked
}

/** @param {number | null | undefined} totalSec @returns {string} */
export function formatDuration(totalSec) {
  const sec = Math.max(0, Math.round(totalSec || 0))
  const m = Math.floor(sec / 60)
  const s = String(sec % 60).padStart(2, '0')
  return `${m}:${s}`
}

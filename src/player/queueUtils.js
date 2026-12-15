// Pure queue-pick helpers — split from PlayerContext.jsx (item #11,
// 29 Nov 2026). The provider wraps these with its refs; the pure cores
// live here so the pick rules are unit-testable without React.
import { getRadioCandidates } from '../lib/mixes.js'

/**
 * Next index in the queue: random other track while shuffling, else the
 * next track (wrapping unless repeat is off). A 1-track queue stays put.
 * @param {Array<{id?: string}>} list
 * @param {number} currentIdx
 * @param {boolean} isShuffle
 * @returns {number}
 */
export function pickNextIndexFrom(list, currentIdx, isShuffle, repeat = 'all') {
  if (list.length <= 1) return currentIdx
  if (isShuffle) {
    let idx = currentIdx
    while (idx === currentIdx) {
      idx = Math.floor(Math.random() * list.length)
    }
    return idx
  }
  // v1.2.28: repeat-off must not wrap past the last track.
  if (repeat === 'off' && currentIdx >= list.length - 1) return currentIdx
  return (currentIdx + 1) % list.length
}

/**
 * Radio-lite candidate (PT-016/017): a track similar to the current
 * one, from the loaded catalog — never the current track, never
 * anything already queued, never a hidden track. With a 1-track
 * catalog this is honestly null (no fake tracks).
 * @param {Array<Object>} catalog
 * @param {Object|null} current
 * @param {Set<string>} excludeIds ids already in a queue
 * @param {string[]} hiddenIds
 * @returns {Object|null}
 */
export function pickRadioCandidateFrom(catalog, current, excludeIds, hiddenIds) {
  if (!Array.isArray(catalog) || catalog.length === 0) return null
  const [candidate] = getRadioCandidates(catalog, current, {
    hiddenIds,
    excludeIds,
    limit: 1,
  })
  return candidate || null
}

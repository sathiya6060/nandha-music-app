// Player pure helpers + persisted-state readers.
// Split from PlayerContext.jsx (item #11, 29 Nov 2026): verbatim move,
// behaviour identical. Everything here is side-effect-free except the
// localStorage reads, and is unit-tested via the PlayerContext imports
// (guestGate.test.js, playerPlayTarget.test.js, stopPlayback.test.js).
import { audioUrl } from '../lib/config.js'
import { sanitizeQueue } from '../lib/validateStored.js'
import {
  PREVIEW_SECONDS,
  LS_VOLUME,
  LS_QUALITY,
  LS_QUEUE,
  LS_USER_QUEUE,
} from './playerConstants.js'

/**
 * UI track shape (subset the player touches).
 * @typedef {Object} PlayerTrack
 * @property {string} id
 * @property {string} [slug]
 * @property {string} [dbId]
 * @property {string} [titleTa]
 * @property {string} [titleEn]
 * @property {string} [artist]
 * @property {string} [album]
 * @property {string} [genre]
 * @property {number} [durationSec]
 * @property {number} [hookStartSec]
 * @property {string} [audio128]
 * @property {string} [audio320]
 * @property {string} [cover]
 * @property {string} [status]
 * @property {number} [plays]
 */

/** Pure guest-gate predicate, exported for tests (see guestGate.test.js).
 * @param {number} currentTime
 * @param {boolean} isGuest
 * @returns {boolean}
 */
export function guestPreviewEnded(currentTime, isGuest) {
  return Boolean(isGuest) && currentTime >= PREVIEW_SECONDS
}

/** The player state after stopPlayback(): empty queue, no track,
 *  paused, closed. Exported for tests (see stopPlayback.test.js);
 *  stopPlayback() applies exactly these values. */
export function stoppedPlayerState() {
  return {
    queue: [],
    queueIndex: 0,
    isPlaying: false,
    isLoading: false,
    currentTime: 0,
    duration: 0,
    isPlayerOpen: false,
    previewEnded: false,
  }
}

/**
 * Pure queue resolution for play(track, queueList), exported for
 * tests (see playerPlayTarget.test.js). A track that is already in
 * the given queue plays at its own index; a track that is NOT in
 * the queue is appended and plays at the appended index — it must
 * never silently fall back to queue[0] (28 Nov 2026: pressing Play
 * on Malaiyoram / on a draft played Vaazhvinil instead, because
 * findIndex returned -1 and the target defaulted to 0).
 * @param {PlayerTrack[]} queueList
 * @param {PlayerTrack} trackToPlay
 * @returns {{ queue: PlayerTrack[], target: number }}
 */
export function resolvePlayTarget(queueList, trackToPlay) {
  const list = Array.isArray(queueList) ? queueList : []
  const idx = list.findIndex((t) => t && trackToPlay && t.id === trackToPlay.id)
  if (idx >= 0) return { queue: list, target: idx }
  return { queue: [...list, trackToPlay], target: list.length }
}

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw == null ? fallback : JSON.parse(raw)
  } catch {
    return fallback
  }
}

export function readVolume() {
  try {
    const raw = localStorage.getItem(LS_VOLUME)
    const v = raw == null ? 0.8 : Number(raw)
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.8
  } catch {
    return 0.8
  }
}

export function readQuality() {
  try {
    return localStorage.getItem(LS_QUALITY) === '320' ? '320' : '128'
  } catch {
    return '128'
  }
}

export function readQueue() {
  const saved = readJSON(LS_QUEUE, null)
  if (saved && Array.isArray(saved.queue)) {
    // A3-6 (28 Nov 2026): validate restored queue entries — a tampered
    // stored entry with a forged audio URL must never be played.
    const queue = sanitizeQueue(saved.queue)
    return {
      queue,
      queueIndex:
        Number.isInteger(saved.queueIndex) &&
        saved.queueIndex >= 0 &&
        saved.queueIndex < queue.length
          ? saved.queueIndex
          : 0,
    }
  }
  return { queue: [], queueIndex: 0 }
}

/** User-added queue (PT-015): tracks the listener queued explicitly.
 *  These play BEFORE the context queue continues. */
export function readUserQueue() {
  const saved = readJSON(LS_USER_QUEUE, null)
  // A3-6 (28 Nov 2026): same validation as the main queue.
  return sanitizeQueue(saved)
}

export function readStoredFlag(key, defaultValue) {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return defaultValue
    return raw === '1'
  } catch {
    return defaultValue
  }
}

/**
 * Resolve the playable audio URL for a track at a given quality.
 * @param {PlayerTrack} track
 * @param {string} [quality]
 * @returns {string|null}
 */
export function resolveAudioUrl(track, quality = '128') {
  if (!track) return null
  try {
    const url = audioUrl(track, quality)
    if (url) return url
  } catch {
    /* fall through to the raw fields */
  }
  const url = quality === '320' ? track.audio320 || track.audio128 : track.audio128 || track.audio320
  return url || null
}

/**
 * @param {PlayerTrack} track
 * @param {string} [quality]
 * @returns {boolean}
 */
export function isPlayable(track, quality = '128') {
  if (!track) return false
  return Boolean(resolveAudioUrl(track, quality))
}

/**
 * Hook start for Discover-feed playback: when a track is played from the
 * Discover feed (opts.fromDiscover), playback starts at track.hookStartSec
 * instead of 0. Returns 0 for a normal start, a missing/invalid hook, or a
 * hook at/after the end of the track.
 * @param {PlayerTrack} track
 * @param {{ fromDiscover?: boolean }} [opts]
 * @returns {number}
 */
export function hookStartFor(track, opts = {}) {
  if (!opts || !opts.fromDiscover) return 0
  const start = Number(track?.hookStartSec)
  if (!Number.isFinite(start) || start <= 0) return 0
  if (Number.isFinite(track?.durationSec) && start >= track.durationSec) return 0
  return start
}

/**
 * @param {number} s
 * @returns {string}
 */
export function formatTime(s) {
  if (!Number.isFinite(s) || s < 0) return '0:00'
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${String(sec).padStart(2, '0')}`
}

// Player pure helpers (item 10, 29 Nov 2026): these lived in
// PlayerContext.jsx alongside the PlayerProvider component, which
// tripped react(only-export-components) — a component file must only
// export components. The provider imports them back from here; the
// unit tests import them from here too. Behaviour is unchanged —
// this is a verbatim move.
import { audioUrl } from '../lib/config.js'

export const PREVIEW_SECONDS = 5

/**
 * Double-tap grace (28 Nov 2026, PR #17): a second Play tap that
 * lands within this window after a Play request is an accidental
 * double-tap, not a deliberate Pause / restart. Live: two taps
 * ~466 ms apart stopped the song at 0:00 — the warm signed-URL
 * mint resolves in ~0 ms (cached URL), so PR #16's isLoading
 * no-op, which only covers the mint window, had already cleared
 * and the second tap toggled Pause / reloaded the track. 700 ms
 * covers double-taps while a deliberate Pause 700 ms+ after Play
 * still works at once.
 */
export const DOUBLE_TAP_GRACE_MS = 700

/** Pure guest-gate predicate, exported for tests (see guestGate.test.js). */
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
 */
export function resolvePlayTarget(queueList, trackToPlay) {
  const list = Array.isArray(queueList) ? queueList : []
  const idx = list.findIndex((t) => t && trackToPlay && t.id === trackToPlay.id)
  if (idx >= 0) return { queue: list, target: idx }
  return { queue: [...list, trackToPlay], target: list.length }
}

/** Resolve the playable audio URL for a track.
 *  Task 3 (30 Nov 2026): the 320 kbps option is removed — one
 *  quality only (the 128 path; audio320 survives as a legacy
 *  fallback when a track has no audio128). */
export function resolveAudioUrl(track) {
  if (!track) return null
  try {
    const url = audioUrl(track)
    if (url) return url
  } catch {
    /* fall through to the raw fields */
  }
  const url = track.audio128 || track.audio320
  return url || null
}

export function isPlayable(track) {
  if (!track) return false
  return Boolean(resolveAudioUrl(track))
}

/**
 * Item 19 — a pinned track whose catalog row never loaded (offline)
 * carries pinnedOffline: true (Library's synthetic fallback) and no
 * audio URL, so isPlayable would reject it before the pinned blob
 * is ever tried. When offline, let it through: the blob lookup in
 * attachSrc is the real check, and the signed-in gate inside
 * getPinnedAudioBlobUrl still applies — a guest never gets the bytes.
 */
export function canPlayOfflinePinned(track) {
  return (
    typeof navigator !== 'undefined' &&
    navigator.onLine === false &&
    track?.pinnedOffline === true
  )
}

/**
 * Review #12 — play count on ACTUAL listened time, not position: a
 * scrub to 0:30 (or to the end) used to count a play without listening.
 * The <audio> timeupdate handler feeds every position here; only small
 * forward steps (0 < delta < LISTEN_MAX_STEP_SEC) are real playback —
 * a seek is a bigger jump (or backwards) and adds nothing.
 * `state` is { id, sec, lastT } (a ref's value) and is updated in place.
 */
export const PLAY_COUNT_SECONDS = 30
export const LISTEN_MAX_STEP_SEC = 2

export function newListenState() {
  return { id: null, sec: 0, lastT: null }
}

export function accumulateListened(state, trackId, t) {
  if (!state || trackId == null || !Number.isFinite(t)) return state
  if (state.id !== trackId) {
    state.id = trackId
    state.sec = 0
    state.lastT = t
    return state
  }
  if (Number.isFinite(state.lastT)) {
    const delta = t - state.lastT
    if (delta > 0 && delta < LISTEN_MAX_STEP_SEC) state.sec += delta
  }
  state.lastT = t
  return state
}

/** Has enough been listened to count a play? 30 s, or — at a natural
 *  end of a short track — half its duration. */
export function hasListenedEnough(listenedSec, durationSec, { ended = false } = {}) {
  const sec = Number.isFinite(listenedSec) ? listenedSec : 0
  if (sec >= PLAY_COUNT_SECONDS) return true
  if (!ended) return false
  const total = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0
  return total > 0 && sec >= Math.min(PLAY_COUNT_SECONDS, total * 0.5)
}

export function formatTime(s) {
  if (!Number.isFinite(s) || s < 0) return '0:00'
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${String(sec).padStart(2, '0')}`
}

/** HLS/MSE duration grows stepwise from a small window (synthetic
 *  #57); a signed-in listener's displayed duration never shrinks
 *  below the catalog duration. Guests keep the preview duration. */
export function displayDuration(audioDuration, catalogDuration, isGuest) {
  if (!Number.isFinite(audioDuration)) return null
  if (!isGuest && Number.isFinite(catalogDuration)) return Math.max(catalogDuration, audioDuration)
  return audioDuration
}

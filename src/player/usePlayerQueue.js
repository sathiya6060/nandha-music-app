// Queue + transport — split from PlayerContext.jsx (item #11, 29 Nov 2026).
// Verbatim move of the queue navigation and play() callbacks — behaviour
// identical, including the PR #17 double-tap grace and the
// never-play-queue[0] rule. The hook takes the provider's refs, setters
// and engine callbacks as params (all ref-stable, so the callbacks keep
// the same identity semantics as the original useCallbacks).
import { useCallback } from 'react'
import { getHiddenIds } from '../lib/hiddenTracks.js'
import { clampGuestHookStart } from '../lib/guestGate.js'
import { DOUBLE_TAP_GRACE_MS, UNPLAYABLE_NOTICE } from './playerConstants.js'
import { hookStartFor, isPlayable, resolvePlayTarget } from './playerUtils.js'
import { pickNextIndexFrom, pickRadioCandidateFrom } from './queueUtils.js'

/**
 * @param {Object} deps provider refs + stable setters/callbacks
 * @param {import('react').RefObject<HTMLAudioElement|null>} deps.audioRef
 * @param {import('react').MutableRefObject<Array>} deps.queueRef
 * @param {import('react').MutableRefObject<number>} deps.queueIndexRef
 * @param {import('react').MutableRefObject<Array>} deps.userQueueRef
 * @param {import('react').MutableRefObject<Array>} deps.catalogRef
 * @param {import('react').MutableRefObject<Object|null>} deps.trackRef
 * @param {import('react').MutableRefObject<boolean>} deps.shuffleRef
 * @param {import('react').MutableRefObject<boolean>} deps.smartShuffleRef
 * @param {import('react').MutableRefObject<boolean>} deps.smartInterleaveRef
 * @param {import('react').MutableRefObject<boolean>} deps.isLoadingRef
 * @param {import('react').MutableRefObject<boolean>} deps.isPlayingRef
 * @param {import('react').MutableRefObject<number>} deps.lastPlayRequestAtRef
 * @param {import('react').MutableRefObject<boolean>} deps.guestRef
 * @param {import('react').MutableRefObject<boolean>} deps.previewEndedRef
 * @param {(queue: Array) => void} deps.setQueue
 * @param {(queue: Array) => void} deps.setUserQueue
 * @param {(seconds: number) => void} deps.setCurrentTime
 * @param {(ended: boolean) => void} deps.setPreviewEnded
 * @param {(message: string) => void} deps.showNotice
 * @param {Function} deps.loadTrackAt
 * @param {Function} deps.skipToNextPlayable
 * @returns {{ pickNextIndex: Function, pickRadioCandidate: Function,
 *   playFromUserQueue: Function, playNextFromUserQueue: Function,
 *   playRadioCandidate: Function, next: Function, prev: Function, play: Function }}
 */
export function usePlayerQueue({
  audioRef,
  queueRef,
  queueIndexRef,
  userQueueRef,
  catalogRef,
  trackRef,
  shuffleRef,
  repeatRef,
  smartShuffleRef,
  smartInterleaveRef,
  isLoadingRef,
  isPlayingRef,
  lastPlayRequestAtRef,
  guestRef,
  previewEndedRef,
  setQueue,
  setUserQueue,
  setCurrentTime,
  setPreviewEnded,
  showNotice,
  loadTrackAt,
  skipToNextPlayable,
}) {
  const pickNextIndex = useCallback(
    (currentIdx) => pickNextIndexFrom(queueRef.current, currentIdx, shuffleRef.current, repeatRef?.current),
    [queueRef, shuffleRef],
  )

  /**
   * Radio-lite candidate (PT-016/017): a track similar to the current
   * one, from the loaded catalog — never the current track, never
   * anything already queued, never a hidden track. With a 1-track
   * catalog this is honestly null (no fake tracks).
   */
  const pickRadioCandidate = useCallback(() => {
    const catalog = catalogRef.current || []
    if (catalog.length === 0) return null
    const current = trackRef.current
    const exclude = new Set([
      ...queueRef.current.map((t) => t?.id),
      ...userQueueRef.current.map((t) => t?.id),
    ])
    return pickRadioCandidateFrom(catalog, current, exclude, getHiddenIds())
  }, [catalogRef, trackRef, queueRef, userQueueRef])

  /**
   * Play one user-added track now (PT-015): it leaves the user queue,
   * is spliced into the context queue right after the current track,
   * and plays. Returns false for a bad index.
   */
  const playFromUserQueue = useCallback((index, autoplay = true) => {
    const pending = userQueueRef.current
    if (index < 0 || index >= pending.length) return false
    const item = pending[index]
    const rest = pending.filter((_, i) => i !== index)
    userQueueRef.current = rest
    setUserQueue(rest)
    const list = queueRef.current
    const insertAt = queueIndexRef.current + 1
    const nextList = [...list]
    nextList.splice(insertAt, 0, item)
    queueRef.current = nextList
    setQueue(nextList)
    if (!loadTrackAt(insertAt, { autoplay })) skipToNextPlayable(insertAt, { autoplay })
    return true
  }, [userQueueRef, queueRef, queueIndexRef, setUserQueue, setQueue, loadTrackAt, skipToNextPlayable])

  /**
   * Play the next user-added track (PT-015): the head of the user
   * queue plays before the context continues. False when empty.
   */
  const playNextFromUserQueue = useCallback((autoplay = true) => playFromUserQueue(0, autoplay), [playFromUserQueue])

  /** Append a radio recommendation and play it (PT-016). False when
   *  there is no candidate (e.g. a 1-track catalog). */
  const playRadioCandidate = useCallback(() => {
    const candidate = pickRadioCandidate()
    if (!candidate) return false
    const list = queueRef.current
    const nextList = [...list, candidate]
    queueRef.current = nextList
    setQueue(nextList)
    if (!loadTrackAt(nextList.length - 1)) skipToNextPlayable(nextList.length - 1)
    return true
  }, [pickRadioCandidate, loadTrackAt, skipToNextPlayable, queueRef, setQueue])

  const next = useCallback((opts) => {
    const list = queueRef.current
    if (list.length === 0) return
    // v1.2.28: prev/next preserve the paused state. Only an explicit
    // autoplay (track ended) or a currently-playing/loading track
    // starts the next one playing.
    const autoplay = opts?.autoplay ?? Boolean(isPlayingRef.current || isLoadingRef.current || (audioRef.current && !audioRef.current.paused))
    // 1. User-added tracks play before the context continues (PT-015).
    if (playNextFromUserQueue(autoplay)) return
    // FIX P2-24: a one-track queue used to RESTART the same song on
    // "next" (modulo wrap). Nothing is next — do nothing; the buttons
    // are disabled in the UI for the same condition.
    if (list.length === 1) return
    // v1.2.28: repeat-off at the last track does not wrap to the first.
    if (!shuffleRef.current && repeatRef?.current === 'off' && queueIndexRef.current >= list.length - 1) return
    // 2. Smart Shuffle-lite (PT-017): while shuffle is on, alternate a
    //    normal shuffle pick with a similar catalog track slipped in
    //    after the current one. No candidate (1-track catalog) falls
    //    through to the normal pick.
    if (shuffleRef.current && smartShuffleRef.current) {
      if (smartInterleaveRef.current) {
        smartInterleaveRef.current = false
        const candidate = pickRadioCandidate()
        if (candidate) {
          const insertAt = queueIndexRef.current + 1
          const nextList = [...list]
          nextList.splice(insertAt, 0, candidate)
          queueRef.current = nextList
          setQueue(nextList)
          if (!loadTrackAt(insertAt, { autoplay })) skipToNextPlayable(insertAt, { autoplay })
          return
        }
      } else {
        smartInterleaveRef.current = true
      }
    }
    const idx = pickNextIndex(queueIndexRef.current)
    if (!loadTrackAt(idx, { autoplay })) {
      // Landed on an unplayable track — keep walking forward.
      skipToNextPlayable(idx, { autoplay })
    }
  }, [loadTrackAt, pickNextIndex, skipToNextPlayable, playNextFromUserQueue, pickRadioCandidate, queueRef, shuffleRef, queueIndexRef, smartShuffleRef, smartInterleaveRef, setQueue])

  const prev = useCallback((opts) => {
    const autoplay = opts?.autoplay ?? Boolean(isPlayingRef.current || isLoadingRef.current || (audioRef.current && !audioRef.current.paused))
    const audio = audioRef.current
    const list = queueRef.current
    if (list.length === 0) return
    // If more than 3s in, restart the current track (standard behaviour).
    // For a guest this also re-opens the 5s preview from the start.
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0
      setCurrentTime(0)
      previewEndedRef.current = false
      setPreviewEnded(false)
      return
    }
    // FIX P2-24: one-track queue — "previous" has nowhere to go.
    if (list.length === 1) {
      if (audio) audio.currentTime = 0
      setCurrentTime(0)
      return
    }
    // v1.2.28: repeat-off at the first track restarts it instead of
    // wrapping to the last track.
    if (repeatRef?.current === 'off' && queueIndexRef.current <= 0) {
      if (audio) audio.currentTime = 0
      setCurrentTime(0)
      return
    }
    const idx =
      (queueIndexRef.current - 1 + list.length) % list.length
    if (!loadTrackAt(idx, { autoplay })) {
      // Walk backwards for a playable track.
      for (let step = 1; step <= list.length; step += 1) {
        const back = (idx - step + list.length * 2) % list.length
        if (isPlayable(list[back])) {
          loadTrackAt(back, { autoplay })
          return
        }
      }
      showNotice(UNPLAYABLE_NOTICE)
    }
  }, [loadTrackAt, showNotice, audioRef, queueRef, queueIndexRef, setCurrentTime, previewEndedRef, setPreviewEnded])

  /** Play a track. `opts.fromDiscover` starts at the track's hook
   *  (track.hookStartSec, default 0) instead of the beginning.
   *  M4: for a guest, a hook at/past the 5s preview limit is forced to
   *  0 — otherwise the gate pauses immediately and the guest hears
   *  nothing. Signed-in users keep hook playback unchanged.
   *  Existing 1- and 2-arg calls are unchanged. */
  const play = useCallback(
    (trackToPlay, queueList, opts = {}) => {
      if (!trackToPlay) return
      // 28 Nov 2026 (PR #17): a rapid double-tap on a Play button
      // used to reload the already-playing track (new mint, src
      // reset, the player ended stopped at 0:00). A second Play
      // for the SAME track while it is loading, or within the grace
      // window after the last Play request, is a duplicate tap —
      // ignore it. A different track still switches immediately,
      // and a later tap restarts the track as before. queueRef /
      // queueIndexRef are updated synchronously by play() itself,
      // so the current-track read here is fresh even for taps in
      // the same tick (trackRef only syncs via effect).
      const currentNow =
        queueRef.current[queueIndexRef.current] || trackRef.current
      if (currentNow && currentNow.id === trackToPlay.id) {
        if (isLoadingRef.current) return
        if (
          isPlayingRef.current &&
          Date.now() - lastPlayRequestAtRef.current < DOUBLE_TAP_GRACE_MS
        )
          return
      }
      lastPlayRequestAtRef.current = Date.now()
      // M4 / M23: for a guest, a hook at/past the 5s preview limit is
      // forced to 0 — otherwise the gate pauses immediately and the
      // guest hears nothing. Signed-in users keep hook playback.
      const hookAt = clampGuestHookStart(hookStartFor(trackToPlay, opts), guestRef.current)
      if (queueList && Array.isArray(queueList) && queueList.length > 0) {
        // resolvePlayTarget: a track missing from the queue is
        // appended and played — never queue[0] by silent default.
        const { queue, target } = resolvePlayTarget(queueList, trackToPlay)
        queueRef.current = queue
        setQueue(queue)
        queueIndexRef.current = target
        if (!loadTrackAt(target, { startAt: hookAt })) {
          skipToNextPlayable(target)
        }
        return
      }
      const list = queueRef.current
      const existing = list.findIndex((t) => t && t.id === trackToPlay.id)
      if (existing >= 0) {
        if (!loadTrackAt(existing, { startAt: hookAt })) skipToNextPlayable(existing)
      } else {
        const nextList = [...list, trackToPlay]
        queueRef.current = nextList
        setQueue(nextList)
        const target = nextList.length - 1
        queueIndexRef.current = target
        if (!loadTrackAt(target, { startAt: hookAt })) skipToNextPlayable(target)
      }
    },
    [
      loadTrackAt,
      skipToNextPlayable,
      queueRef,
      queueIndexRef,
      trackRef,
      isLoadingRef,
      isPlayingRef,
      lastPlayRequestAtRef,
      guestRef,
      setQueue,
    ],
  )

  return {
    pickNextIndex,
    pickRadioCandidate,
    playFromUserQueue,
    playNextFromUserQueue,
    playRadioCandidate,
    next,
    prev,
    play,
  }
}

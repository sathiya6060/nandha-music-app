// Audio engine — split from PlayerContext.jsx (item #11, 29 Nov 2026).
// Verbatim move of attachSrc / loadTrackAt / skipToNextPlayable —
// behaviour identical. The hook takes the provider's refs, setters and
// showNotice as params (all ref-stable, so the callbacks keep the same
// identity semantics as the original useCallbacks); it owns no state.
import { useCallback } from 'react'
import { getPinnedAudioBlobUrl } from '../lib/pwa.js'
import {
  dropSignedAudioUrl,
  fileNameOf,
  isSignedTrack,
  resolvePlayableUrl,
} from '../lib/signedAudio.js'
import { attachHls } from '../lib/hlsPlayback.js'
import { PREVIEW_SECONDS, UNPLAYABLE_NOTICE } from './playerConstants.js'
import { isPlayable } from './playerUtils.js'
import { canPlayOfflinePinned } from './playerHelpers.js'

// One shared <audio> element -> one live HLS session at a time.
let hlsHandle = null

/**
 * @param {Object} deps provider refs + stable setters/callbacks
 * @param {import('react').RefObject<HTMLAudioElement|null>} deps.audioRef
 * @param {import('react').MutableRefObject<Array>} deps.queueRef
 * @param {import('react').MutableRefObject<number>} deps.loadSeqRef
 * @param {import('react').MutableRefObject<string|null>} deps.signedRetryRef
 * @param {import('react').MutableRefObject<string|null>} deps.pinnedFallbackRef
 * @param {import('react').MutableRefObject<string|null>} deps.pinnedBlobRef
 * @param {import('react').MutableRefObject<Object|null>} deps.prefetchRef
 * @param {import('react').MutableRefObject<string|null>} deps.playCountedRef
 * @param {import('react').MutableRefObject<string|null>} deps.prefetchedForRef
 * @param {import('react').MutableRefObject<boolean>} deps.previewEndedRef
 * @param {import('react').MutableRefObject<boolean>} deps.guestRef
 * @param {import('react').MutableRefObject<string|null>} [deps.userIdRef] signed-in user id (review #9: pin owner check)
 * @param {import('react').MutableRefObject<Object>} [deps.listenedRef] listened-time state (review #12)
 * @param {(index: number) => void} deps.setQueueIndex
 * @param {(seconds: number) => void} deps.setCurrentTime
 * @param {(seconds: number) => void} deps.setDuration
 * @param {(ended: boolean) => void} deps.setPreviewEnded
 * @param {(playing: boolean) => void} deps.setIsPlaying
 * @param {(loading: boolean) => void} deps.setIsLoading
 * @param {(message: string) => void} deps.showNotice
 * @returns {{ attachSrc: Function, loadTrackAt: Function, skipToNextPlayable: Function }}
 */
export function useAudioEngine({
  audioRef,
  queueRef,
  loadSeqRef,
  signedRetryRef,
  pinnedFallbackRef,
  pinnedBlobRef,
  prefetchRef,
  playCountedRef,
  prefetchedForRef,
  previewEndedRef,
  guestRef,
  userIdRef,
  listenedRef,
  setQueueIndex,
  setCurrentTime,
  setDuration,
  setPreviewEnded,
  setIsPlaying,
  setIsLoading,
  showNotice,
}) {
  /**
   * Attach a playable src to the shared <audio> element. Async because the
   * real track's URL is minted per play from the Edge Function (90 s
   * signed URL, Task 3); every other track resolves synchronously. `silent`
   * suppresses the failure notice (used by the mount restore, which runs
   * without a user gesture). Returns false when no URL could be resolved.
   * Stale guard: if the user moved to another track while the signed URL
   * was being minted, the late result is discarded.
   */
  const attachSrc = useCallback(
    async function attachSrcImpl(
      audio,
      trackToLoad,
      { autoplay = true, startAt = 0, silent = false, skipHls = false } = {},
    ) {
      const seq = loadSeqRef.current
      // Offline + pinned (PT-019): play the cached copy instead of
      // minting a signed URL the network cannot serve. The blob URL is
      // revoked when the next src is attached (see below) so repeated
      // plays do not leak object URLs.
      let url = null
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        // Review #9: the pin must belong to the signed-in user.
        url = await getPinnedAudioBlobUrl(trackToLoad, {
          isSignedIn: !guestRef.current,
          userId: userIdRef ? userIdRef.current : null,
        })
      }
      // Encrypted HLS first for protected tracks (signed-in, online). Any
      // miss (no HLS copy, unsupported, failure) falls back to the signed
      // MP3 path below, so playback never depends on HLS being set up.
      if (hlsHandle) { hlsHandle.destroy(); hlsHandle = null }
      let hlsAttached = false
    let started = false
      // v1.2.28: mint the MP3 fallback in parallel with the HLS try below,
    // so a slow/failed first fragment falls back instantly instead of
    // paying the signed-URL mint serially after the 800 ms HLS cap. The
    // catch is attached now so a mint failure never surfaces as an
    // unhandled rejection when HLS wins.
    const mp3UrlPromise = !url && isSignedTrack(trackToLoad)
      ? resolvePlayableUrl(trackToLoad).catch(() => null)
      : null
    if (!url && !skipHls && isSignedTrack(trackToLoad) && !guestRef.current) {
        // HLS must never delay play: wait for first fragment (12 s cap), then fall
        // back to MP3 (a late HLS handle is destroyed, never attached).
        let hlsRaceOpen = true
        const hlsTry = attachHls(audio, fileNameOf(trackToLoad), {
          expectedDurationSec: trackToLoad.durationSec,
          shouldAttach: () => hlsRaceOpen && seq === loadSeqRef.current,
          onFatal: () => {
            if (seq !== loadSeqRef.current) return
            if (hlsHandle) { hlsHandle.destroy(); hlsHandle = null }
            void attachSrcImpl(audio, trackToLoad, { autoplay: started ? !audio.paused || audio.currentTime === 0 : autoplay, startAt: audio.currentTime || 0, silent: true, skipHls: true })
          },
        })
        const handle = await Promise.race([
          hlsTry,
          new Promise((resolve) => { setTimeout(() => { hlsRaceOpen = false; resolve(null) }, 12000) }),
        ])
        if (!handle) hlsTry.then((late) => { if (late) late.destroy() }).catch(() => {})
        if (seq !== loadSeqRef.current) {
          if (handle) handle.destroy()
          return false
        }
        if (handle) { hlsHandle = handle; hlsAttached = true }
      }
      if (!url && !hlsAttached) {
      url = mp3UrlPromise !== null ? await mp3UrlPromise : await resolvePlayableUrl(trackToLoad)
      if (!url && mp3UrlPromise !== null) url = await resolvePlayableUrl(trackToLoad).catch(() => null)
    }
      if (seq !== loadSeqRef.current) {
        // Review #14: a discarded pinned blob URL holds the whole song
        // in memory — revoke it instead of leaking one per fast skip.
        if (typeof url === 'string' && url.startsWith('blob:')) URL.revokeObjectURL(url)
        return false
      }
      if (!url && !hlsAttached) {
        // H15: a failed mint used to leave the PREVIOUS track's src
        // attached — it kept playing under the new track's UI. Clear
        // the element first, so a failure is silence, not a wrong song.
        audio.removeAttribute('src')
        audio.load()
        setIsLoading(false)
        if (!silent) {
          showNotice('Could not play this track — try again')
          setIsPlaying(false)
        }
        return false
      }
      if (pinnedBlobRef.current) {
        URL.revokeObjectURL(pinnedBlobRef.current)
        pinnedBlobRef.current = null
      }
      if (!hlsAttached) {
        if (url.startsWith('blob:')) pinnedBlobRef.current = url
        audio.src = url
        audio.load()
      }

      // Clamp the hook start inside the track; 0 = normal start.
      const hookAt =
        Number.isFinite(startAt) &&
        startAt > 0 &&
        (!Number.isFinite(trackToLoad.durationSec) ||
          startAt < trackToLoad.durationSec)
          ? startAt
          : 0

      const startPlayback = async (attempt = 0) => {
      started = true
        try {
          const onCanPlay = () => { if (audio.paused) void audio.play().catch(() => {}) }
          audio.addEventListener('canplay', onCanPlay, { once: true })
          await audio.play()
          if (audio.paused && audio.readyState >= 3) void audio.play().catch(() => {})
          if (seq !== loadSeqRef.current) return
          setIsPlaying(true)
          setIsLoading(false)
        } catch (err) {
          if (seq !== loadSeqRef.current) return
          // Autoplay blocked (e.g. iOS needs a gesture) — stay paused,
          // the user can tap play. Not an error.
          if (err?.name === 'NotAllowedError') {
            setIsPlaying(false)
            setIsLoading(false)
            return
          }
          // A transient media/load interruption used to reset silently
          // with no toast (Malaiyoram, 7 Dec 2026). Drop the possibly
          // stale signed URL and retry once with a fresh mint; only a
          // second failure surfaces the notice.
          if (attempt === 0 && !silent) {
            if (hlsHandle) { hlsHandle.destroy(); hlsHandle = null }
            dropSignedAudioUrl(fileNameOf(trackToLoad))
            const freshUrl = await resolvePlayableUrl(trackToLoad)
            if (seq !== loadSeqRef.current) return
            if (freshUrl) {
              audio.src = freshUrl
              audio.load()
              await startPlayback(1)
              return
            }
          }
          setIsPlaying(false)
          setIsLoading(false)
          if (!silent) showNotice('Could not play this track — try again')
        }
      }

      if (hookAt > 0) {
        // Seek only once metadata is available, then start playing.
        setCurrentTime(hookAt)
        const applyStart = () => {
          audio.removeEventListener('loadedmetadata', applyStart)
          try {
            audio.currentTime = hookAt
          } catch {
            /* seeking before enough data — the timeupdate handler recovers */
          }
          setCurrentTime(hookAt)
          if (autoplay) void startPlayback()
        else setIsLoading(false)
        }
        // Metadata may already be cached (e.g. restored session).
        if (audio.readyState >= 1) applyStart()
        else audio.addEventListener('loadedmetadata', applyStart)
      } else if (autoplay) {
      void startPlayback()
    } else {
      // Paused prev/next load: source is attached, nothing will fire
      // play/canplay to clear the spinner, so clear it here.
      setIsLoading(false)
    }
      return true
    },
    [showNotice, loadSeqRef, pinnedBlobRef, guestRef, userIdRef, setCurrentTime, setIsLoading, setIsPlaying],
  )

  /** Load (but do not necessarily play) the track at `index`. Returns false
   *  when the track has no audio — caller then skips on.
   *  `opts.startAt` (seconds) starts playback part-way in — used for
   *  Discover-feed hook playback; 0 (default) starts at the beginning. */
  const loadTrackAt = useCallback(
    (index, { autoplay = true, startAt = 0 } = {}) => {
      const list = queueRef.current
      const nextTrack = list[index]
      if (!nextTrack) return false
      const audio = audioRef.current
      if (!audio) return false

      setQueueIndex(index)
      setCurrentTime(0)
      // PR #20: a guest hears the 5 s preview clip, so the duration
      // shown is 5 s from the start — the full track length would
      // flash to 0:05 when the clip's metadata loads. Signed-in
      // listeners keep the full duration.
      setDuration(
        guestRef.current
          ? PREVIEW_SECONDS
          : Number.isFinite(nextTrack.durationSec)
            ? nextTrack.durationSec
            : 0,
      )
      playCountedRef.current = null
      prefetchedForRef.current = null
      // Review #12: a new load starts a fresh listened-time count.
      if (listenedRef) listenedRef.current = { id: null, sec: 0, lastT: null }
      // A new track starts a fresh guest preview.
      previewEndedRef.current = false
      setPreviewEnded(false)
      if (prefetchRef.current) {
        prefetchRef.current.src = ''
        prefetchRef.current = null
      }

      if (!isPlayable(nextTrack) && !canPlayOfflinePinned(nextTrack)) {
        showNotice(UNPLAYABLE_NOTICE)
        audio.removeAttribute('src')
        audio.load()
        setIsPlaying(false)
        return false
      }

      // Stop the previous track immediately. Leaving its src attached
      // while the next signed URL mints lets its timeupdate handler
      // overwrite the new track's 0:00/duration and keeps competing
      // network/media work alive (Malaiyoram stall, 7 Dec 2026).
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      setIsPlaying(false)
      loadSeqRef.current += 1
      signedRetryRef.current = null
      pinnedFallbackRef.current = null
      // The load has started: the signed URL is minted async, so the
      // UI shows a spinner from this instant — the tap must never
      // look dead while the mint is in flight (28 Nov 2026).
      setIsLoading(true)
      // Fire-and-forget: the signed URL is minted async, but the track IS
      // playable, so loadTrackAt still returns true synchronously (callers
      // rely on it to decide whether to skip on). attachSrc shows a notice
      // itself if the URL cannot be minted.
      attachSrc(audio, nextTrack, {
        autoplay,
        startAt,
      })
      return true
    },
    [
      showNotice,
      attachSrc,
      queueRef,
      audioRef,
      setQueueIndex,
      setCurrentTime,
      setDuration,
      playCountedRef,
      prefetchedForRef,
      listenedRef,
      previewEndedRef,
      guestRef,
      setPreviewEnded,
      prefetchRef,
      loadSeqRef,
      signedRetryRef,
      pinnedFallbackRef,
      setIsLoading,
      setIsPlaying,
    ],
  )

  /** Advance to the next playable track from `fromIndex`. Returns true if
   *  one was loaded. The loop guard covers a queue of unplayable tracks. */
  const skipToNextPlayable = useCallback(
    (fromIndex, { autoplay = true } = {}) => {
      const list = queueRef.current
      if (list.length === 0) return false
      for (let step = 1; step <= list.length; step += 1) {
        const idx = (fromIndex + step) % list.length
        if (isPlayable(list[idx])) {
          return loadTrackAt(idx, { autoplay })
        }
      }
      // No playable track in the whole queue.
      showNotice(UNPLAYABLE_NOTICE)
      setIsPlaying(false)
      return false
    },
    [loadTrackAt, showNotice, queueRef, setIsPlaying],
  )

  return { attachSrc, loadTrackAt, skipToNextPlayable }
}

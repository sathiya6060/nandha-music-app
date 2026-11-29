// Guest preview gate hook — split from PlayerContext.jsx (item #11,
// 29 Nov 2026). Verbatim move of the preview-ended state, the refs the
// audio handlers read, the seconds-left countdown, the sign-in lift,
// and the dismiss-prompt rewind — behaviour identical.
//
// Guest preview limit (user rule, 26 Nov 2026): without sign-in only
// the first 5 seconds of a song play; signed-in users get the full
// song. The 5s gate itself lives in the <audio> timeupdate handler
// (still in PlayerContext); this hook owns the gate's state.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PREVIEW_SECONDS } from './playerConstants.js'

/**
 * @param {Object} params
 * @param {boolean} params.isGuest
 * @param {Object|null} params.user signed-in user (null while restoring)
 * @param {Object|null} params.track current track
 * @param {number} params.currentTime
 * @param {import('react').RefObject<HTMLAudioElement|null>} params.audioRef
 * @param {(seconds: number) => void} params.setCurrentTime
 * @returns {{ previewEnded: boolean,
 *   setPreviewEnded: (value: boolean) => void,
 *   previewEndedRef: import('react').MutableRefObject<boolean>,
 *   guestRef: import('react').MutableRefObject<boolean>,
 *   previewSecondsLeft: number|null,
 *   dismissPreviewPrompt: () => void }}
 */
export function useGuestPreview({ isGuest, user, track, currentTime, audioRef, setCurrentTime }) {
  const [previewEnded, setPreviewEnded] = useState(false)
  const guestRef = useRef(isGuest)
  const previewEndedRef = useRef(false)

  // Item 6 (27 Nov 2026): seconds left in the guest 5s preview, or null
  // when there is no live preview (signed in, no track, preview already
  // ended). The mini player + full player show a "Sign in for full
  // songs" hint with this countdown BEFORE the gate fires; the 5s gate
  // itself is unchanged.
  const previewSecondsLeft = useMemo(() => {
    if (isGuest && track && !previewEnded) {
      const left = PREVIEW_SECONDS - currentTime
      return left > 0 ? Math.ceil(left) : null
    }
    return null
  }, [isGuest, track, previewEnded, currentTime])

  // Keep the preview-gate refs in sync (audio handlers read refs, not
  // stale closures, so the gate works without re-subscribing handlers).
  useEffect(() => {
    guestRef.current = isGuest
  }, [isGuest])
  useEffect(() => {
    previewEndedRef.current = previewEnded
  }, [previewEnded])

  // Signing in lifts the preview gate: clear the ended prompt so the
  // listener can resume from where the preview stopped.
  useEffect(() => {
    if (user) {
      previewEndedRef.current = false
      setPreviewEnded(false)
    }
  }, [user])

  /**
   * Dismiss the guest preview-ended banner without signing in. The
   * prompt is advisory, never a trap: hiding it rewinds the preview
   * to 0 (still paused) so tapping play replays the 5s preview from
   * the start. Clearing the flag alone would resume at 5.08s and the
   * timeupdate gate would re-show the banner instantly.
   */
  const dismissPreviewPrompt = useCallback(() => {
    const audio = audioRef.current
    if (audio) {
      // Pause first (the gate already paused it — this is belt and
      // braces so dismiss can never resume playback), and guard the
      // seek: some streams reject seeking before enough data, and a
      // throw here must not skip the flag-clearing lines below and
      // leave the banner stuck on screen.
      audio.pause()
      try {
        audio.currentTime = 0
      } catch {
        /* ignore — the banner is hidden either way */
      }
    }
    previewEndedRef.current = false
    setPreviewEnded(false)
    setCurrentTime(0)
  }, [audioRef, setCurrentTime])

  return {
    previewEnded,
    setPreviewEnded,
    previewEndedRef,
    guestRef,
    previewSecondsLeft,
    dismissPreviewPrompt,
  }
}

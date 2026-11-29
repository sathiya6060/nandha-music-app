// Sleep timer hook (PT-014) — split from PlayerContext.jsx (item #11,
// 29 Nov 2026). Verbatim move of the timer state, the 1s countdown
// display tick, and set/clear — behaviour identical.
//
// `minutes` (5/10/15/30/60) stops playback when the time is up;
// 'end-of-track' stops at the end of the current track (handled in
// onEnded); null clears it. Per-session — it does not survive a
// reload, and stopPlayback clears it.
//
// The expiry callback arrives as a ref (not a prop) because the
// provider's stopPlayback is defined after this hook runs; the ref is
// assigned during render and the timeout only ever fires on a user-set
// timer, long after mount.
import { useCallback, useEffect, useRef, useState } from 'react'
import { sleepEndsAt, sleepRemainingMs } from '../lib/sleepTimer.js'

/**
 * @typedef {Object} SleepTimerState
 * @property {'minutes'|'end-of-track'} mode
 * @property {number} [minutes]
 * @property {number|null} endsAt
 */

/**
 * @param {import('react').MutableRefObject<(() => void)|null>} onExpireRef
 * called when a minutes timer fires
 * @returns {{ sleepTimer: SleepTimerState|null, sleepRemainingSec: number,
 *   setSleepTimer: (option: number|'end-of-track'|null|undefined) => void,
 *   clearSleepTimer: () => void,
 *   sleepTimerRef: import('react').MutableRefObject<SleepTimerState|null> }}
 */
export function useSleepTimer(onExpireRef) {
  const sleepTimeoutRef = useRef(null) // minutes-timer id
  const sleepTimerRef = useRef(null) // current { mode, endsAt } for handlers
  // Sleep timer (PT-014): null | { mode: 'minutes', minutes: number, endsAt: number } | { mode: 'end-of-track', endsAt: null }.
  const [sleepTimer, setSleepTimerState] = useState(null)
  const [sleepRemainingSec, setSleepRemainingSec] = useState(0)

  useEffect(() => {
    sleepTimerRef.current = sleepTimer
  }, [sleepTimer])

  // Sleep-timer countdown display: tick once a second while a
  // minutes timer is armed. The firing itself is a setTimeout in
  // setSleepTimer (below), not this interval. The remaining-seconds
  // reset lives in clearSleepTimer/setSleepTimer (event handlers),
  // not here — setState synchronously in an effect is the
  // react(set-state-in-effect) pattern the lint baseline avoids.
  useEffect(() => {
    if (!sleepTimer || sleepTimer.mode !== 'minutes' || !sleepTimer.endsAt) {
      return undefined
    }
    const tick = () => {
      const left = sleepRemainingMs(sleepTimer.endsAt)
      setSleepRemainingSec(Math.ceil(left / 1000))
      if (left <= 0) clearInterval(id)
    }
    const id = setInterval(tick, 1000)
    tick()
    return () => clearInterval(id)
  }, [sleepTimer])

  useEffect(
    () => () => {
      if (sleepTimeoutRef.current) clearTimeout(sleepTimeoutRef.current)
    },
    [],
  )

  const setSleepTimer = useCallback(
    (option) => {
      if (sleepTimeoutRef.current) {
        clearTimeout(sleepTimeoutRef.current)
        sleepTimeoutRef.current = null
      }
      if (option === null || option === undefined) {
        setSleepTimerState(null)
        return
      }
      if (option === 'end-of-track') {
        setSleepTimerState({ mode: 'end-of-track', endsAt: null })
        return
      }
      const minutes = Number(option)
      if (!Number.isFinite(minutes) || minutes <= 0) {
        setSleepTimerState(null)
        return
      }
      const endsAt = sleepEndsAt(minutes)
      // H14: the state used to be { mode, endsAt } with no minutes, so
      // the sheet (which reads sleepTimer.minutes) never showed the
      // active timer. The minutes field is the sheet's source of truth.
      setSleepTimerState({ mode: 'minutes', minutes, endsAt })
      sleepTimeoutRef.current = setTimeout(() => {
        sleepTimeoutRef.current = null
        setSleepTimerState(null)
        onExpireRef.current?.()
      }, Math.max(0, endsAt - Date.now()))
    },
    [onExpireRef],
  )

  const clearSleepTimer = useCallback(() => {
    if (sleepTimeoutRef.current) {
      clearTimeout(sleepTimeoutRef.current)
      sleepTimeoutRef.current = null
    }
    setSleepTimerState(null)
    setSleepRemainingSec(0)
  }, [])

  return { sleepTimer, sleepRemainingSec, setSleepTimer, clearSleepTimer, sleepTimerRef }
}

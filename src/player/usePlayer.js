// usePlayer hook (item 10, 29 Nov 2026): moved out of
// PlayerContext.jsx, which must only export the PlayerProvider
// component (react/only-export-components). Verbatim move.
import { useContext } from 'react'
import { PlayerContext } from './playerContext.js'

export function usePlayer() {
  const ctx = useContext(PlayerContext)
  if (!ctx) {
    throw new Error('usePlayer must be used inside <PlayerProvider>')
  }
  return ctx
}

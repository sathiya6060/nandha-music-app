// Player context object (item 10, 29 Nov 2026): the context lives in
// its own file because react(only-export-components) flags a context
// exported from a file that also exports a component — "Move your
// React context(s) to a separate file". PlayerContext.jsx (the
// provider) and usePlayer.js (the hook) both import it from here.
import { createContext } from 'react'

export const PlayerContext = createContext(null)

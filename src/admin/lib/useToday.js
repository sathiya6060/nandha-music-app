// useToday (item 10, 29 Nov 2026): the current date as state, for
// admin pages that render a "today" label. `new Date()` during render
// is impure (react/purity), so the date lives in state: initialized
// once per mount and refreshed at the next midnight, so the label
// stays current across midnight — the same behaviour as the old
// render-time call, which recomputed on every render.
import { useEffect, useState } from 'react'

export function useToday() {
  const [today, setToday] = useState(() => new Date())
  useEffect(() => {
    const now = new Date()
    const midnight = new Date(now)
    midnight.setHours(24, 0, 0, 0)
    const timer = setTimeout(() => setToday(new Date()), midnight - now)
    return () => clearTimeout(timer)
  }, [])
  return today
}

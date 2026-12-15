// Seam tests for the item #11 player split — the pure cores that moved
// out of PlayerContext.jsx (queueUtils.js, playerUtils.js). The provider
// behaviour around them is covered by the existing player suites
// (playerDoubleTap / playerPlay / playerLoading); these pin the pure
// rules themselves: shuffle never repeats the current track, the radio
// pick never returns the current / queued / hidden track, hook starts
// and time formatting.
import { describe, it, expect } from 'vitest'
import { pickNextIndexFrom, pickRadioCandidateFrom } from '../queueUtils.js'
import { hookStartFor, formatTime } from '../playerUtils.js'

const tracks = [
  { id: 'a', genre: 'Melody', artist: 'Nandha', status: 'published' },
  { id: 'b', genre: 'Melody', artist: 'Nandha', status: 'published' },
  { id: 'c', genre: 'Devotional', artist: 'Other', status: 'published' },
  { id: 'd', genre: 'Melody', artist: 'Nandha', status: 'draft' },
]

describe('pickNextIndexFrom', () => {
  it('advances to the next track and wraps at the end', () => {
    expect(pickNextIndexFrom(tracks, 0, false)).toBe(1)
    expect(pickNextIndexFrom(tracks, 3, false)).toBe(0)
  })

  it('does not wrap at the end when repeat is off (v1.2.28)', () => {
    expect(pickNextIndexFrom(tracks, 3, false, 'off')).toBe(3)
    expect(pickNextIndexFrom(tracks, 2, false, 'off')).toBe(3)
    expect(pickNextIndexFrom(tracks, 3, false, 'all')).toBe(0)
    expect(pickNextIndexFrom(tracks, 3, false, 'one')).toBe(0)
  })

  it('stays put on a 1-track queue', () => {
    expect(pickNextIndexFrom([tracks[0]], 0, false)).toBe(0)
    expect(pickNextIndexFrom([tracks[0]], 0, true)).toBe(0)
  })

  it('never picks the current track while shuffling', () => {
    for (let i = 0; i < 50; i += 1) {
      expect(pickNextIndexFrom(tracks, 1, true)).not.toBe(1)
    }
  })
})

describe('pickRadioCandidateFrom', () => {
  it('returns a same-genre published track, never the current one', () => {
    const candidate = pickRadioCandidateFrom(tracks, tracks[0], new Set(), [])
    expect(candidate).not.toBeNull()
    expect(candidate.id).not.toBe('a')
    expect(candidate.status).toBe('published')
  })

  it('returns null when everything else is excluded or hidden', () => {
    expect(pickRadioCandidateFrom(tracks, tracks[0], new Set(['b', 'c']), [])).toBeNull()
    expect(pickRadioCandidateFrom(tracks, tracks[0], new Set(['b']), ['c'])).toBeNull()
  })

  it('returns null for an empty catalog', () => {
    expect(pickRadioCandidateFrom([], tracks[0], new Set(), [])).toBeNull()
  })
})

describe('hookStartFor', () => {
  const track = { hookStartSec: 32, durationSec: 300 }
  it('returns 0 for a normal start', () => {
    expect(hookStartFor(track)).toBe(0)
    expect(hookStartFor(track, {})).toBe(0)
  })

  it('returns the hook start for a Discover start', () => {
    expect(hookStartFor(track, { fromDiscover: true })).toBe(32)
  })

  it('returns 0 for a missing, invalid or past-the-end hook', () => {
    expect(hookStartFor({}, { fromDiscover: true })).toBe(0)
    expect(hookStartFor({ hookStartSec: 0 }, { fromDiscover: true })).toBe(0)
    expect(hookStartFor({ hookStartSec: 400, durationSec: 300 }, { fromDiscover: true })).toBe(0)
  })
})

describe('formatTime', () => {
  it('formats minutes:seconds with zero padding', () => {
    expect(formatTime(0)).toBe('0:00')
    expect(formatTime(65)).toBe('1:05')
    expect(formatTime(600)).toBe('10:00')
  })

  it('returns 0:00 for invalid input', () => {
    expect(formatTime(NaN)).toBe('0:00')
    expect(formatTime(-5)).toBe('0:00')
  })
})

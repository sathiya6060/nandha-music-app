// Royalties play-count forgery fix (gate-rules PR, 2 Jan 2027).
// Contract (TDD RED, written before the fix): play_events rows that look
// like seek/scrub abuse (many short-spaced plays for the same track from
// the same session in a tight time window) must NOT count 1:1 toward
// royalties. detectSuspiciousPlaySequence() flags a track+session run of
// plays whose played_at timestamps are closer together than a track's own
// minimum plausible listen time, and aggregateRoyalties() must discount
// (not silently drop) flagged runs rather than trust the raw count field.
import { describe, it, expect } from 'vitest'
import { aggregateRoyalties, detectSuspiciousPlaySequence } from '../royalties.js'

const TRACKS = new Map([
  ['uuid-a', { title: 'Vaazhvinil Orumurayenum', artist: 'Nandha Music', slug: 'vaazhvinil-orumurayenum', durationSec: 180 }],
])

describe('detectSuspiciousPlaySequence (forgery contract)', () => {
  it('flags plays for the same track+session spaced closer than a plausible minimum listen', () => {
    const events = Array.from({ length: 5 }, (_, i) => ({
      track_id: 'uuid-a',
      session_id: 'sess-1',
      count: 1,
      played_at: new Date(Date.UTC(2026, 11, 1, 10, 0, i * 9)).toISOString(),
    }))
    const flagged = detectSuspiciousPlaySequence(events, TRACKS)
    expect(flagged.has('uuid-a:sess-1')).toBe(true)
  })

  it('does not flag plays spaced far enough apart to be genuine listens', () => {
    const events = [
      { track_id: 'uuid-a', session_id: 'sess-2', count: 1, played_at: '2026-12-01T10:00:00.000Z' },
      { track_id: 'uuid-a', session_id: 'sess-2', count: 1, played_at: '2026-12-01T10:05:00.000Z' },
    ]
    const flagged = detectSuspiciousPlaySequence(events, TRACKS)
    expect(flagged.has('uuid-a:sess-2')).toBe(false)
  })

  it('does not flag a single play (nothing to compare)', () => {
    const events = [{ track_id: 'uuid-a', session_id: 'sess-3', count: 1, played_at: '2026-12-01T10:00:00.000Z' }]
    expect(detectSuspiciousPlaySequence(events, TRACKS).size).toBe(0)
  })
})

describe('aggregateRoyalties discounts flagged seek-inflated runs', () => {
  it('counts a flagged run as at most 1 play, not the raw event count', () => {
    const events = Array.from({ length: 20 }, (_, i) => ({
      track_id: 'uuid-a',
      session_id: 'sess-flood',
      count: 1,
      played_at: new Date(Date.UTC(2026, 11, 1, 10, 0, i * 5)).toISOString(),
    }))
    const rows = aggregateRoyalties(events, TRACKS, { from: '2026-12-01', to: '2026-12-01' })
    expect(rows[0].plays).toBeLessThanOrEqual(1)
  })

  it('still counts genuine, well-spaced plays normally (no false positive discount)', () => {
    const events = [
      { track_id: 'uuid-a', session_id: 'sess-real', count: 1, played_at: '2026-12-01T10:00:00.000Z' },
      { track_id: 'uuid-a', session_id: 'sess-real', count: 1, played_at: '2026-12-01T10:05:00.000Z' },
      { track_id: 'uuid-a', session_id: 'sess-real', count: 1, played_at: '2026-12-01T10:10:00.000Z' },
    ]
    const rows = aggregateRoyalties(events, TRACKS, { from: '2026-12-01', to: '2026-12-01' })
    expect(rows[0].plays).toBe(3)
  })

  it('a guest (no session_id) play sequence is still checked by IP/anon bucket, not given a free pass', () => {
    const events = Array.from({ length: 10 }, (_, i) => ({
      track_id: 'uuid-a',
      session_id: null,
      count: 1,
      played_at: new Date(Date.UTC(2026, 11, 1, 11, 0, i * 3)).toISOString(),
    }))
    const rows = aggregateRoyalties(events, TRACKS, { from: '2026-12-01', to: '2026-12-01' })
    expect(rows[0].plays).toBeLessThan(10)
  })
})

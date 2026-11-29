// Item 17 — royalties / plays CSV export per artist.
// Pure logic (no Supabase, no DOM): aggregate play_events per track
// inside a date range, then render a CSV. Written first (TDD RED).
import { describe, it, expect } from 'vitest'
import {
  aggregateRoyalties,
  toRoyaltiesCsv,
  defaultRoyaltyRange,
  csvEscape,
} from '../royalties.js'

const TRACKS = new Map([
  ['uuid-a', { title: 'Vaazhvinil Orumurayenum', artist: 'Nandha Music', slug: 'vaazhvinil-orumurayenum' }],
  ['uuid-b', { title: 'Marakka Mudiyuma', artist: 'Nandha Music', slug: 'marakka-mudiyuma' }],
  ['uuid-c', { title: 'Song, With "Quotes"', artist: 'Artist, X', slug: 'quoted-song' }],
])

const EVENTS = [
  { track_id: 'uuid-a', count: 10, played_at: '2026-11-29T10:00:00Z' },
  { track_id: 'uuid-a', count: 4, played_at: '2026-11-30T10:00:00Z' },
  { track_id: 'uuid-b', count: 7, played_at: '2026-11-29T10:00:00Z' },
  { track_id: 'uuid-b', count: null, played_at: '2026-11-29T11:00:00Z' },
]

describe('aggregateRoyalties', () => {
  it('sums counts per track and sorts plays desc', () => {
    const rows = aggregateRoyalties(EVENTS, TRACKS, { from: '2026-11-29', to: '2026-11-30' })
    expect(rows).toEqual([
      { trackId: 'uuid-a', slug: 'vaazhvinil-orumurayenum', title: 'Vaazhvinil Orumurayenum', artist: 'Nandha Music', plays: 14 },
      { trackId: 'uuid-b', slug: 'marakka-mudiyuma', title: 'Marakka Mudiyuma', artist: 'Nandha Music', plays: 8 },
    ])
  })

  it('treats a missing count as 1 play', () => {
    const rows = aggregateRoyalties(
      [{ track_id: 'uuid-b', played_at: '2026-11-29T10:00:00Z' }],
      TRACKS,
      { from: '2026-11-29', to: '2026-11-29' },
    )
    expect(rows[0].plays).toBe(1)
  })

  it('excludes plays outside the date range (to is inclusive)', () => {
    const rows = aggregateRoyalties(EVENTS, TRACKS, { from: '2026-11-30', to: '2026-11-30' })
    expect(rows).toEqual([
      { trackId: 'uuid-a', slug: 'vaazhvinil-orumurayenum', title: 'Vaazhvinil Orumurayenum', artist: 'Nandha Music', plays: 4 },
    ])
  })

  it('skips plays for unknown/deleted tracks and unparseable dates', () => {
    const rows = aggregateRoyalties(
      [
        { track_id: 'uuid-deleted', count: 99, played_at: '2026-11-29T10:00:00Z' },
        { track_id: 'uuid-a', count: 5, played_at: 'not-a-date' },
        { track_id: 'uuid-a', count: -3, played_at: '2026-11-29T10:00:00Z' },
      ],
      TRACKS,
      { from: '2026-11-29', to: '2026-11-29' },
    )
    expect(rows).toEqual([])
  })

  it('returns no rows for an empty event list', () => {
    expect(aggregateRoyalties([], TRACKS, { from: '2026-11-29', to: '2026-11-30' })).toEqual([])
  })
})

describe('toRoyaltiesCsv', () => {
  it('renders the header plus one row per track', () => {
    const csv = toRoyaltiesCsv(
      [
        { trackId: 'uuid-a', slug: 'vaazhvinil-orumurayenum', title: 'Vaazhvinil Orumurayenum', artist: 'Nandha Music', plays: 14 },
      ],
      { from: '2026-11-01', to: '2026-11-30' },
    )
    expect(csv).toBe(
      'track_id,slug,title,artist,plays,from,to\n' +
        'uuid-a,vaazhvinil-orumurayenum,Vaazhvinil Orumurayenum,Nandha Music,14,2026-11-01,2026-11-30\n',
    )
  })

  it('renders header only when there are no rows', () => {
    expect(toRoyaltiesCsv([], { from: '2026-11-01', to: '2026-11-30' })).toBe(
      'track_id,slug,title,artist,plays,from,to\n',
    )
  })

  it('quotes fields containing commas, quotes or newlines', () => {
    expect(csvEscape('Song, With "Quotes"')).toBe('"Song, With ""Quotes"""')
    expect(csvEscape('plain')).toBe('plain')
    expect(csvEscape('line1\nline2')).toBe('"line1\nline2"')
    const csv = toRoyaltiesCsv(
      [{ trackId: 'uuid-c', slug: 'quoted-song', title: 'Song, With "Quotes"', artist: 'Artist, X', plays: 3 }],
      { from: '2026-11-01', to: '2026-11-30' },
    )
    expect(csv).toContain('"Song, With ""Quotes""","Artist, X"')
  })
})

describe('defaultRoyaltyRange', () => {
  it('covers the last 30 days ending today', () => {
    const range = defaultRoyaltyRange(new Date('2026-11-29T10:00:00Z'))
    expect(range).toEqual({ from: '2026-10-31', to: '2026-11-29' })
  })
})

// Item 17 — royalties / plays CSV export per artist.
// Pure logic (no Supabase, no DOM): aggregate play_events per track
// inside a date range, then render a CSV. Written first (TDD RED).
import { describe, it, expect } from 'vitest'
import {
  aggregateRoyalties,
  toRoyaltiesCsv,
  defaultRoyaltyRange,
  csvEscape,
  royaltyQueryBounds,
  fetchAllPages,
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

  // Review fix (10 Dec 2026): spreadsheet formula injection.
  it('neutralises values that start a spreadsheet formula', () => {
    expect(csvEscape('=SUM(A1)')).toBe("'=SUM(A1)")
    expect(csvEscape('+1')).toBe("'+1")
    expect(csvEscape('@cmd')).toBe("'@cmd")
  })
})

describe('defaultRoyaltyRange', () => {
  it('covers the last 30 days ending today', () => {
    const range = defaultRoyaltyRange(new Date('2026-11-29T10:00:00Z'))
    expect(range).toEqual({ from: '2026-10-31', to: '2026-11-29' })
  })
})

// Review fix (10 Dec 2026, M6): local-day bounds + full paging.
describe('royaltyQueryBounds', () => {
  it('spans local midnight of `from` to local end of `to` (same days aggregateRoyalties buckets by)', () => {
    const { fromIso, toIso } = royaltyQueryBounds({ from: '2026-11-29', to: '2026-11-30' })
    expect(fromIso).toBe(new Date(2026, 10, 29, 0, 0, 0, 0).toISOString())
    expect(toIso).toBe(new Date(2026, 10, 30, 23, 59, 59, 999).toISOString())
  })
})

describe('fetchAllPages', () => {
  it('keeps reading pages until a short page comes back', async () => {
    const all = Array.from({ length: 2500 }, (_, i) => ({ id: i }))
    const calls = []
    const result = await fetchAllPages(async (from, to) => {
      calls.push([from, to])
      return { data: all.slice(from, to + 1), error: null }
    })
    expect(result.error).toBeNull()
    expect(result.data).toHaveLength(2500)
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })

  it('reads one extra (empty) page when the total is an exact multiple', async () => {
    const all = Array.from({ length: 4 }, (_, i) => ({ id: i }))
    const result = await fetchAllPages(async (from, to) => ({ data: all.slice(from, to + 1), error: null }), 2)
    expect(result.data).toHaveLength(4)
  })

  it('returns the error (never a partial total) when a page fails', async () => {
    const result = await fetchAllPages(async (from) =>
      from === 0
        ? { data: Array.from({ length: 1000 }, () => ({})), error: null }
        : { data: null, error: { message: 'boom' } },
    )
    expect(result).toEqual({ data: null, error: { message: 'boom' }, truncated: false })
  })

  it('reports truncated at the 100k cap instead of a silent partial total (PR #79 guard)', async () => {
    const result = await fetchAllPages(async () => ({ data: Array.from({ length: 1000 }, () => ({})), error: null }))
    expect(result.truncated).toBe(true)
    expect(result.data).toHaveLength(100000)
    expect(result.error).toBeNull()
  })

  it('exact cap with no more rows still flags truncated (safe side)', async () => {
    const result = await fetchAllPages(async (from) => ({ data: from < 4 ? [{}, {}] : [], error: null }), 2, 4)
    expect(result.truncated).toBe(true)
    expect(result.data).toHaveLength(4)
  })
})

// Release gate (P2-21) + lyrics shaping regression tests (10 Dec 2026).
//
// RLS lets listeners read every status='published' row, so a track an
// admin published with a FUTURE release_date / scheduled_at was listed
// and playable before its release day. fetchTracks({ publishedOnly })
// now drops those rows (Asia/Kolkata calendar date); the admin list
// (publishedOnly: false) keeps them.
//
// shapeLyricsRows: the synced shape was built from the Tamil row only
// (and only when the Tamil row was flagged synced), so English-only
// synced lyrics lost every timestamp; a non-numeric startSec became
// NaN / was dropped inconsistently.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockDb = vi.hoisted(() => ({ tracks: [], lyrics: [] }))

vi.mock('../../supabase.js', () => {
  function makeBuilder(table) {
    const builder = {
      select: () => builder,
      eq: () => builder,
      order: () => builder,
      in: () => builder,
      limit: () => builder,
      maybeSingle: () => builder,
      then(resolve, reject) {
        let data = []
        if (table === 'tracks') data = mockDb.tracks
        else if (table === 'lyrics') data = mockDb.lyrics
        return Promise.resolve({ data, error: null }).then(resolve, reject)
      },
    }
    return builder
  }
  return {
    isSupabaseConfigured: true,
    supabase: { from: (table) => makeBuilder(table) },
  }
})

import { fetchTracks, shapeLyricsRows } from '../catalogFetch.js'
import { clearCatalogRowCache } from '../catalogState.js'
import { isReleased, filterReleased, kolkataToday } from '../catalogMappers.js'

function row(id, slug, extra = {}) {
  return {
    id,
    slug,
    title_en: slug,
    title_ta: null,
    artist_id: null,
    album_id: null,
    composer: '',
    genre: 'Devotional',
    language: 'Tamil',
    duration_sec: 200,
    audio_128_url: `audio/${slug}.mp3`,
    audio_320_url: `audio/${slug}.mp3`,
    cover_url: null,
    status: 'published',
    plays: 0,
    release_date: '2020-01-01',
    scheduled_at: null,
    ...extra,
  }
}

beforeEach(() => {
  clearCatalogRowCache()
  mockDb.lyrics = []
  mockDb.tracks = [
    row('11111111-1111-1111-1111-111111111111', 'released-song'),
    row('22222222-2222-2222-2222-222222222222', 'future-date-song', { release_date: '2999-01-01' }),
    row('33333333-3333-3333-3333-333333333333', 'future-scheduled-song', {
      release_date: null,
      scheduled_at: '2999-01-01T00:00:00Z',
    }),
    row('44444444-4444-4444-4444-444444444444', 'undated-song', { release_date: null }),
  ]
})

describe('isReleased / kolkataToday (P2-21)', () => {
  // 18:30 UTC on 10 Dec = 00:00 IST on 11 Dec.
  const BEFORE_IST_MIDNIGHT = new Date('2026-12-10T18:29:59Z')
  const AT_IST_MIDNIGHT = new Date('2026-12-10T18:30:00Z')

  it('uses the Asia/Kolkata calendar date', () => {
    expect(kolkataToday(BEFORE_IST_MIDNIGHT)).toBe('2026-12-10')
    expect(kolkataToday(AT_IST_MIDNIGHT)).toBe('2026-12-11')
    expect(kolkataToday(new Date('invalid'))).toBeNull()
  })

  it('a release_date is released from IST midnight of that day', () => {
    const album = { releaseDate: '2026-12-11', status: 'published' }
    expect(isReleased(album, BEFORE_IST_MIDNIGHT)).toBe(false)
    expect(isReleased(album, AT_IST_MIDNIGHT)).toBe(true)
    expect(isReleased({ release_date: '2026-12-10' }, BEFORE_IST_MIDNIGHT)).toBe(true)
  })

  it('a future scheduled_at is not released, a past one is (inclusive)', () => {
    const at = '2026-12-10T10:00:00Z'
    expect(isReleased({ scheduledAt: at }, new Date('2026-12-10T09:59:59Z'))).toBe(false)
    expect(isReleased({ scheduledAt: at }, new Date(at))).toBe(true)
    expect(isReleased({ scheduled_at: at, release_date: '2026-12-01' }, new Date('2026-12-10T09:00:00Z'))).toBe(false)
  })

  it('missing or unparseable dates never hide a row', () => {
    const now = new Date('2026-12-10T12:00:00Z')
    expect(isReleased({ releaseDate: null, scheduledAt: null }, now)).toBe(true)
    expect(isReleased({ releaseDate: 'not-a-date', scheduledAt: 'nope' }, now)).toBe(true)
    expect(isReleased(null, now)).toBe(false)
  })

  it('filterReleased keeps order and passes non-arrays through', () => {
    const now = new Date('2026-12-10T12:00:00Z')
    const list = [{ id: 'a', releaseDate: '2026-12-01' }, { id: 'b', releaseDate: '2026-12-25' }, { id: 'c' }]
    expect(filterReleased(list, now).map((x) => x.id)).toEqual(['a', 'c'])
    expect(filterReleased(undefined, now)).toBeUndefined()
  })
})

describe('fetchTracks release gate (P2-21)', () => {
  it('published lists drop future release_date / scheduled_at rows', async () => {
    const list = await fetchTracks({ publishedOnly: true })
    expect(list.map((t) => t.id)).toEqual(['released-song', 'undated-song'])
  })

  it('the admin list (publishedOnly: false) keeps unreleased rows', async () => {
    const list = await fetchTracks({ publishedOnly: false })
    expect(list.map((t) => t.id)).toEqual([
      'released-song',
      'future-date-song',
      'future-scheduled-song',
      'undated-song',
    ])
  })
})

describe('shapeLyricsRows (lyrics review)', () => {
  it('English-only synced lyrics keep their timestamps', () => {
    const shaped = shapeLyricsRows([
      { lang: 'en', synced: true, lines: [{ text: 'one', startSec: 1 }, { text: 'two', startSec: 5 }] },
    ])
    expect(shaped.en).toEqual(['one', 'two'])
    expect(shaped.synced).toEqual([
      { t: 1, ta: '', en: 'one' },
      { t: 5, ta: '', en: 'two' },
    ])
  })

  it('either row flagged synced counts, and times fall back to the other row', () => {
    const shaped = shapeLyricsRows([
      { lang: 'ta', synced: false, lines: [{ text: 'அ', startSec: null }, { text: 'ஆ', startSec: null }] },
      { lang: 'en', synced: true, lines: [{ text: 'a', startSec: 2 }, { text: 'aa', startSec: 7 }] },
    ])
    expect(shaped.synced).toEqual([
      { t: 2, ta: 'அ', en: 'a' },
      { t: 7, ta: 'ஆ', en: 'aa' },
    ])
  })

  it('invalid startSec reads as null, numeric strings are accepted', () => {
    const shaped = shapeLyricsRows([
      {
        lang: 'ta',
        synced: true,
        lines: [
          { text: 'அ', startSec: Number.NaN },
          { text: 'ஆ', startSec: 'abc' },
          { text: 'இ', startSec: '12.5' },
          { text: 'ஈ', startSec: -3 },
          { text: '', startSec: 20 },
        ],
      },
    ])
    expect(shaped.synced).toEqual([
      { t: null, ta: 'அ', en: null },
      { t: null, ta: 'ஆ', en: null },
      { t: 12.5, ta: 'இ', en: null },
      { t: null, ta: 'ஈ', en: null },
    ])
    expect(shaped.ta).toEqual(['அ', 'ஆ', 'இ', 'ஈ'])
  })

  it('English lines beyond the Tamil row are kept, empty rows give null synced', () => {
    const shaped = shapeLyricsRows([
      { lang: 'ta', synced: true, lines: [{ text: 'அ', startSec: 0 }] },
      { lang: 'en', synced: true, lines: [{ text: 'a', startSec: 0 }, { text: 'b', startSec: 4 }] },
    ])
    expect(shaped.synced).toEqual([
      { t: 0, ta: 'அ', en: 'a' },
      { t: 4, ta: '', en: 'b' },
    ])
    expect(shapeLyricsRows([{ lang: 'ta', synced: true, lines: [] }]).synced).toBeNull()
    expect(shapeLyricsRows([{ lang: 'ta', synced: true, lines: null }])).toEqual({ ta: [], en: [], synced: null })
    expect(shapeLyricsRows(null)).toEqual({ ta: [], en: [], synced: null })
  })
})

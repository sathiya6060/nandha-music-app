// P-H1 (full audit, batch 2): duplicate catalog queries — 11 REST
// calls per Home load (artists x4, albums x3, tracks x2, lyrics x2).
// The settled row cache only deduped calls AFTER the first settled;
// Home mounts fetchTracks + fetchAlbums + fetchArtists (+ the
// player's second useTracks) in the same tick, so every caller fired
// its own request before the first settled. These tests pin the
// in-flight dedupe: concurrent callers share one request per table.
//
// The mock counts one REST call per .from(table) invocation, with
// canned rows per table (results may be queued per table, consumed
// in order, so a test can fail the first call and succeed the next).
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockDb = vi.hoisted(() => ({
  calls: {},
  results: {},
}))

function tableResult(table, fallback) {
  const queue = mockDb.results[table]
  if (Array.isArray(queue) && queue.length > 0) return queue.shift()
  return fallback
}

vi.mock('../../supabase.js', () => {
  function makeBuilder(table) {
    mockDb.calls[table] = (mockDb.calls[table] || 0) + 1
    const builder = {
      select() {
        return builder
      },
      eq() {
        return builder
      },
      order() {
        return builder
      },
      in() {
        return builder
      },
      limit() {
        return builder
      },
      maybeSingle() {
        return builder
      },
      then(resolve, reject) {
        let result
        if (table === 'tracks') {
          result = tableResult(table, {
            data: [
              {
                id: '11111111-2222-3333-4444-555555555555',
                slug: 'vaazhvinil-orumurayenum',
                title_en: 'Vaazhvinil Orumurayenum',
                title_ta: 'வாழ்வினில் ஒருமுறையேனும்',
                artist_id: '22222222-3333-4444-5555-666666666666',
                album_id: '33333333-4444-5555-6666-777777777777',
                composer: 'Siddha Guruji',
                lyricist: null,
                genre: 'Devotional',
                language: 'Tamil',
                duration_sec: 224,
                audio_128_url: 'audio/vaazhvinil-orumurayenum.mp3',
                audio_320_url: 'audio/vaazhvinil-orumurayenum.mp3',
                cover_url: null,
                status: 'published',
                plays: 1,
                release_date: '2026-12-10',
                hook_start_sec: 0,
                hook_duration_sec: 30,
                description: null,
                story: null,
                scheduled_at: null,
                review_status: 'approved',
                review_note: null,
                submitted_by: null,
              },
            ],
            error: null,
          })
        } else if (table === 'artists') {
          result = tableResult(table, {
            data: [
              {
                id: '22222222-3333-4444-5555-666666666666',
                name: 'Nandha Music',
                name_ta: null,
                bio_en: null,
                bio_ta: null,
                socials: null,
              },
            ],
            error: null,
          })
        } else if (table === 'albums') {
          result = tableResult(table, {
            data: [
              {
                id: '33333333-4444-5555-6666-777777777777',
                title_en: 'Annamalaiyar',
                title_ta: null,
                artist_id: '22222222-3333-4444-5555-666666666666',
                genre: 'Devotional',
                cover_url: null,
                release_date: '2026-12-10',
                status: 'published',
              },
            ],
            error: null,
          })
        } else if (table === 'lyrics') {
          result = tableResult(table, {
            data: [
              {
                track_id: '11111111-2222-3333-4444-555555555555',
                lang: 'ta',
                lines: ['வாழ்வினில் ஒருமுறையேனும்'],
                synced: null,
              },
            ],
            error: null,
          })
        } else {
          result = { data: [], error: null }
        }
        return Promise.resolve(result).then(resolve, reject)
      },
    }
    return builder
  }
  return {
    isSupabaseConfigured: true,
    supabase: { from: (table) => makeBuilder(table) },
  }
})

import { fetchTracks, fetchAlbums, fetchArtists } from '../catalogFetch.js'
import { clearCatalogRowCache } from '../catalogState.js'

beforeEach(() => {
  mockDb.calls = {}
  mockDb.results = {}
  clearCatalogRowCache()
})

describe('P-H1 — concurrent catalog fetches share one request per table', () => {
  it('fetchTracks + fetchAlbums + fetchArtists + a second fetchTracks in one tick make 4 REST calls, not 11', async () => {
    const [tracks, albums, artists, tracksAgain] = await Promise.all([
      fetchTracks(),
      fetchAlbums(),
      fetchArtists(),
      fetchTracks(),
    ])
    expect(mockDb.calls).toEqual({ artists: 1, albums: 1, tracks: 1, lyrics: 1 })
    expect(tracks).toHaveLength(1)
    expect(tracksAgain).toHaveLength(1)
    expect(albums).toHaveLength(1)
    expect(artists).toHaveLength(1)
    // The shared join context still maps the relations.
    expect(tracks[0].artist).toBe('Nandha Music')
    expect(tracks[0].album).toBe('Annamalaiyar')
    expect(tracks[0].lyricsTa).toEqual(['வாழ்வினில் ஒருமுறையேனும்'])
    expect(albums[0].artist).toBe('Nandha Music')
  })

  it('a later sequential fetchTracks re-queries tracks + lyrics but reuses the settled artists/albums cache', async () => {
    await Promise.all([fetchTracks(), fetchAlbums(), fetchArtists()])
    expect(mockDb.calls).toEqual({ artists: 1, albums: 1, tracks: 1, lyrics: 1 })
    await fetchTracks()
    // In-flight-only dedupe: tracks + lyrics re-query (no settled
    // cache for them), artists/albums stay at 1 (5-min settled cache).
    expect(mockDb.calls).toEqual({ artists: 1, albums: 1, tracks: 2, lyrics: 2 })
  })

  it('a failed in-flight tracks fetch does not poison the slot — the next call retries', async () => {
    mockDb.results.tracks = [
      { data: null, error: { code: '500', message: 'boom' } },
    ]
    await expect(fetchTracks()).rejects.toThrow('boom')
    expect(mockDb.calls.tracks).toBe(1)
    const tracks = await fetchTracks()
    expect(mockDb.calls.tracks).toBe(2)
    expect(tracks).toHaveLength(1)
  })

  it('a failed in-flight artists fetch does not poison the slot — the next call retries', async () => {
    mockDb.results.artists = [
      { data: null, error: { code: '500', message: 'artists down' } },
    ]
    await expect(fetchArtists()).rejects.toThrow('artists down')
    expect(mockDb.calls.artists).toBe(1)
    const artists = await fetchArtists()
    expect(mockDb.calls.artists).toBe(2)
    expect(artists).toHaveLength(1)
  })
})

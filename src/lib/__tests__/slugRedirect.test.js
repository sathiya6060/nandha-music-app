// Item 17 — slug redirects: an old slug resolves to the renamed
// track instead of 404ing (fetchTrack follows slug_redirects).
import { describe, it, expect, vi, beforeEach } from 'vitest'

const TRACK_UUID = '658c2d3e-26ee-49b9-b22f-57ae9fe7d0ae'
const ARTIST_UUID = '24f966e7-6182-4ee9-aab8-668b64ff96c0'

const mockDb = vi.hoisted(() => ({
  redirectRow: null,
  redirectError: null,
  trackRow: null,
}))

// Call-aware builder: the tracks result depends on WHICH eq() the
// query carried (slug miss, then id hit after the redirect).
vi.mock('../supabase.js', () => {
  function makeBuilder(table) {
    const eqs = []
    const builder = {
      select() { return builder },
      order() { return builder },
      eq(key, value) { eqs.push([key, value]); return builder },
      maybeSingle() {
        return Promise.resolve(builder._result())
      },
      _result() {
        if (table === 'tracks') {
          const byId = eqs.find(([k]) => k === 'id')
          if (byId && byId[1] === TRACK_UUID) return { data: mockDb.trackRow, error: null }
          return { data: null, error: null }
        }
        if (table === 'slug_redirects') {
          return { data: mockDb.redirectRow, error: mockDb.redirectError }
        }
        if (table === 'artists') {
          return { data: [{ id: ARTIST_UUID, name: 'Nandha Music', name_ta: '', bio_en: '', bio_ta: '', socials: {} }], error: null }
        }
        if (table === 'albums') return { data: [], error: null }
        if (table === 'lyrics') return { data: [], error: null }
        return { data: null, error: null }
      },
      then(resolve, reject) {
        return Promise.resolve(builder._result()).then(resolve, reject)
      },
    }
    return builder
  }
  return {
    isSupabaseConfigured: true,
    supabase: { from: (table) => makeBuilder(table) },
  }
})

import { fetchTrack, fetchSlugRedirect, clearCatalogRowCache } from '../supabaseCatalog.js'

const trackRow = {
  id: TRACK_UUID,
  slug: 'vaazhvinil-orumurayenum',
  title_en: 'Vaazhvinil Orumurayenum',
  title_ta: 'வாழ்வினில் ஒருமுறையேனும்',
  artist_id: ARTIST_UUID,
  album_id: null,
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
}

beforeEach(() => {
  clearCatalogRowCache()
  mockDb.redirectRow = null
  mockDb.redirectError = null
  mockDb.trackRow = null
})

describe('fetchSlugRedirect', () => {
  it('returns the track uuid for a known old slug', async () => {
    mockDb.redirectRow = { track_id: TRACK_UUID }
    await expect(fetchSlugRedirect('old-name')).resolves.toBe(TRACK_UUID)
  })

  it('returns null when there is no redirect — and when the table is missing (pre-013)', async () => {
    await expect(fetchSlugRedirect('never-existed')).resolves.toBeNull()
    mockDb.redirectError = { code: '42P01', message: 'relation "slug_redirects" does not exist' }
    await expect(fetchSlugRedirect('old-name')).resolves.toBeNull()
  })
})

describe('fetchTrack with a renamed slug', () => {
  it('follows the redirect and returns the renamed track (no 404)', async () => {
    mockDb.redirectRow = { track_id: TRACK_UUID }
    mockDb.trackRow = trackRow
    const track = await fetchTrack('old-name')
    expect(track).not.toBeNull()
    expect(track.slug).toBe('vaazhvinil-orumurayenum')
    expect(track.dbId).toBe(TRACK_UUID)
    expect(track.reviewStatus).toBe('approved')
  })

  it('still returns null for a slug with no redirect', async () => {
    const track = await fetchTrack('never-existed')
    expect(track).toBeNull()
  })
})

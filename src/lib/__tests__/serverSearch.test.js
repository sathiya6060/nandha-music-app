import { describe, expect, it } from 'vitest'
import {
  buildSearchParams,
  isMissingFunctionError,
  mapServerTrackRow,
  pickSuggestions,
  rankServerResults,
  mergeRecentSearches,
} from '../serverSearch.js'
import { foldForSearch } from '../searchMatch.js'

// RED (item 18): server-side search — the RPC params, row mapping,
// ranking (exact > transliterated > fuzzy), empty-state suggestions
// and synced-recents merge do not exist yet.

const ROW = {
  id: '00000000-0000-0000-0000-000000000001',
  slug: 'vaazhvinil-orumurayenum',
  title_en: 'Vaazhvinil Orumurayenum',
  title_ta: 'வாழ்வினில் ஒருமுறையேனும்',
  artist: 'Nandha Music',
  album: 'Annamalaiyar',
  composer: 'Siddha Guruji',
  genre: 'Devotional',
  duration_sec: 253,
  cover_url: 'https://example.invalid/cover.jpg',
  status: 'published',
  plays: 14,
  release_date: '2026-11-27',
  rank: 100,
}

describe('buildSearchParams', () => {
  it('sends the raw query and the folded Latin form', () => {
    const params = buildSearchParams('மலையோரம்')
    expect(params.p_query).toBe('மலையோரம்')
    // Folded: Tamil -> Latin so the server can match title_en too.
    expect(params.p_folded).toBe(foldForSearch('மலையோரம்'))
    expect(params.p_folded).toBe('malaiyoram')
    expect(params.p_limit).toBe(20)
  })

  it('folds a Latin query the same way', () => {
    expect(buildSearchParams('Vaazhvinil').p_folded).toBe('valvinil')
  })

  it('trims and caps the limit', () => {
    expect(buildSearchParams('  vaazhvinil  ').p_query).toBe('vaazhvinil')
    expect(buildSearchParams('x', { limit: 500 }).p_limit).toBe(50)
    expect(buildSearchParams('x', { limit: 0 }).p_limit).toBe(20)
  })
})

describe('mapServerTrackRow', () => {
  it('maps an RPC row to the UI track shape', () => {
    const track = mapServerTrackRow(ROW)
    expect(track.id).toBe('vaazhvinil-orumurayenum')
    expect(track.slug).toBe('vaazhvinil-orumurayenum')
    expect(track.dbId).toBe(ROW.id)
    expect(track.titleEn).toBe('Vaazhvinil Orumurayenum')
    expect(track.titleTa).toBe('வாழ்வினில் ஒருமுறையேனும்')
    expect(track.artist).toBe('Nandha Music')
    expect(track.album).toBe('Annamalaiyar')
    expect(track.genre).toBe('Devotional')
    expect(track.status).toBe('published')
    expect(track.plays).toBe(14)
    expect(track.durationSec).toBe(253)
    expect(track.rank).toBe(100)
  })

  it('returns null for a null row', () => {
    expect(mapServerTrackRow(null)).toBeNull()
  })
})

describe('rankServerResults', () => {
  it('orders exact matches above transliterated above fuzzy', () => {
    const fuzzy = { ...ROW, slug: 'fuzzy', rank: 12 }
    const transliterated = { ...ROW, slug: 'translit', rank: 60 }
    const exact = { ...ROW, slug: 'exact', rank: 100 }
    const ordered = rankServerResults([fuzzy, transliterated, exact])
    expect(ordered.map((t) => t.slug)).toEqual(['exact', 'translit', 'fuzzy'])
  })

  it('breaks rank ties by plays, then title', () => {
    const a = { ...ROW, slug: 'a-track', title_en: 'A Track', rank: 60, plays: 3 }
    const b = { ...ROW, slug: 'b-track', title_en: 'B Track', rank: 60, plays: 9 }
    expect(rankServerResults([a, b]).map((t) => t.slug)).toEqual(['b-track', 'a-track'])
  })

  it('maps rows to UI shape while ranking', () => {
    const ordered = rankServerResults([ROW])
    expect(ordered[0].titleTa).toBe('வாழ்வினில் ஒருமுறையேனும்')
  })
})

describe('pickSuggestions', () => {
  it('uses server suggestions when present', () => {
    const out = pickSuggestions([ROW], [])
    expect(out).toHaveLength(1)
    expect(out[0].id).toBe('vaazhvinil-orumurayenum')
  })

  it('falls back to most-played published tracks when the server has none', () => {
    const catalog = [
      { id: 'a', titleEn: 'A', status: 'published', plays: 2 },
      { id: 'b', titleEn: 'B', status: 'published', plays: 30 },
      { id: 'draft', titleEn: 'Draft', status: 'draft', plays: 99 },
    ]
    const out = pickSuggestions([], catalog)
    expect(out.map((t) => t.id)).toEqual(['b', 'a'])
  })

  it('caps suggestions at 5', () => {
    const catalog = Array.from({ length: 8 }, (_, i) => ({
      id: `t${i}`, titleEn: `T${i}`, status: 'published', plays: i,
    }))
    expect(pickSuggestions([], catalog)).toHaveLength(5)
  })
})

describe('isMissingFunctionError', () => {
  it('recognises the PostgREST missing-function codes', () => {
    expect(isMissingFunctionError({ code: 'PGRST202', message: 'Could not find the function' })).toBe(true)
    expect(isMissingFunctionError({ code: '42883', message: 'function public.search_tracks does not exist' })).toBe(true)
  })

  it('does not treat other failures as a missing function', () => {
    expect(isMissingFunctionError({ code: '42501', message: 'permission denied' })).toBe(false)
    expect(isMissingFunctionError(new Error('network down'))).toBe(false)
    expect(isMissingFunctionError(null)).toBe(false)
  })
})

describe('mergeRecentSearches', () => {
  it('unions local + remote, most recent first, deduped case-insensitively', () => {
    const merged = mergeRecentSearches(['Vaazhvinil', 'Marakka'], ['marakka', 'Malaiyoram'])
    expect(merged).toEqual(['Vaazhvinil', 'Marakka', 'Malaiyoram'])
  })

  it('caps at 8 and keeps local order first', () => {
    const local = ['q1', 'q2', 'q3', 'q4', 'q5']
    const remote = ['r1', 'r2', 'r3', 'r4', 'r5']
    expect(mergeRecentSearches(local, remote)).toHaveLength(8)
    expect(mergeRecentSearches(local, remote).slice(0, 5)).toEqual(local)
  })

  it('drops blanks', () => {
    expect(mergeRecentSearches(['  ', 'Vaazhvinil'], [''])).toEqual(['Vaazhvinil'])
  })
})

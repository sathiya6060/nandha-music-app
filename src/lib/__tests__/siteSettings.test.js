// Migration 034 (10 Dec 2026): Site Settings and the Song of the Day
// are GLOBAL — read from / written to public.site_settings through
// adminStore.js. localStorage is only a cache, and the fallback ONLY
// when Supabase is unconfigured or the read fails. Values are
// validated on read; with no override the automatic Song of the Day
// pick still applies.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  client: null,
  reportError: vi.fn(),
}))

// `supabase` is read at call time, so a getter lets each test choose
// a configured client or none (null = Supabase unconfigured).
vi.mock('../supabase.js', () => ({
  isSupabaseConfigured: true,
  get supabase() {
    return mocks.client
  },
}))
vi.mock('../cache.js', () => ({
  invalidateTrack: vi.fn(),
  invalidateHome: vi.fn(),
  invalidateSearch: vi.fn(),
}))
vi.mock('../monitoring.js', () => ({ reportError: (...args) => mocks.reportError(...args) }))
vi.mock('../serverSearch.js', () => ({ recordSearchMissServer: vi.fn(async () => true) }))

import {
  fetchSiteSettings,
  saveSiteSettings,
  loadSiteSettings,
  fetchSongOfDay,
  saveSongOfDay,
  loadSongOfDay,
  sanitizeSiteSettings,
  sanitizeSongOfDay,
  resetSiteSettingsMemory,
  SITE_SETTINGS_QUERY_KEY,
  SONG_OF_DAY_QUERY_KEY,
} from '../adminStore.js'
import { getSongOfTheDayFrom } from '../catalog/catalogDiscovery.js'
import { getDefaultImage, SITE_URL, DEFAULT_IMAGE } from '../pageMeta.js'

const LS_SETTINGS = 'nandha-site-settings'
const LS_SOTD = 'nandha-song-of-day'

/**
 * Minimal PostgREST stand-in for public.site_settings.
 * rows: { site?: value, song_of_day?: value } (the jsonb `value`).
 */
function makeClient({ rows = {}, readError = null, writeError = null } = {}) {
  const calls = { tables: [], reads: [], upserts: [] }
  const client = {
    calls,
    from(table) {
      calls.tables.push(table)
      let key = null
      let payload = null
      const builder = {
        select() {
          return builder
        },
        eq(column, value) {
          if (column === 'key') key = value
          calls.reads.push(value)
          return builder
        },
        async maybeSingle() {
          if (readError) return { data: null, error: readError }
          return key in rows
            ? { data: { value: rows[key], updated_at: '2026-12-10T10:00:00Z' }, error: null }
            : { data: null, error: null }
        },
        upsert(row, options) {
          payload = row
          calls.upserts.push({ table, row, options })
          return builder
        },
        async single() {
          if (writeError) return { data: null, error: writeError }
          rows[payload.key] = payload.value
          return { data: { value: payload.value, updated_at: '2026-12-10T10:00:00Z' }, error: null }
        },
      }
      return builder
    },
  }
  return client
}

const store = new Map()
beforeEach(() => {
  store.clear()
  mocks.client = null
  mocks.reportError.mockReset()
  resetSiteSettingsMemory()
  vi.stubGlobal('localStorage', {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('site settings — server read', () => {
  it('reads the global row, validates it and caches it locally', async () => {
    mocks.client = makeClient({
      rows: {
        site: {
          announcement: 'New single out now',
          bioEn: 'Tamil label',
          previewImage: '/assets/vaazhvinil-cover.jpg',
          pressPhotos: ['https://cdn.example.com/p1.jpg', 'data:image/png;base64,AAAA', 42],
          contactEmail: 12, // wrong type -> default
          injected: '<script>', // unknown field -> dropped
        },
      },
    })
    const { settings, source, hasRow } = await fetchSiteSettings()
    expect(source).toBe('server')
    expect(hasRow).toBe(true)
    expect(mocks.client.calls.tables).toEqual(['site_settings'])
    expect(mocks.client.calls.reads).toEqual(['site'])
    expect(settings.announcement).toBe('New single out now')
    expect(settings.bioEn).toBe('Tamil label')
    expect(settings.pressPhotos).toEqual(['https://cdn.example.com/p1.jpg'])
    expect(settings.contactEmail).toBe('officialnandhamusic@gmail.com')
    expect(settings).not.toHaveProperty('injected')
    // Cached for the fallback, and the sync read now sees the server value.
    expect(JSON.parse(store.get(LS_SETTINGS)).announcement).toBe('New single out now')
    expect(loadSiteSettings().announcement).toBe('New single out now')
    // The shared-link preview image is the global choice.
    expect(getDefaultImage()).toBe(`${SITE_URL}/assets/vaazhvinil-cover.jpg`)
  })

  it('no server row yet -> defaults (the device copy is NOT used, and not overwritten)', async () => {
    store.set(LS_SETTINGS, JSON.stringify({ announcement: 'device only' }))
    mocks.client = makeClient({ rows: {} })
    const { settings, source, hasRow } = await fetchSiteSettings()
    expect(source).toBe('server')
    expect(hasRow).toBe(false)
    expect(settings.announcement).toBe('')
    expect(settings.previewImage).toBe('/assets/nandha-og.jpg')
    expect(JSON.parse(store.get(LS_SETTINGS)).announcement).toBe('device only')
    expect(getDefaultImage()).toBe(`${SITE_URL}/assets/nandha-og.jpg`)
  })

  it('falls back to the device copy when the read fails', async () => {
    store.set(LS_SETTINGS, JSON.stringify({ announcement: 'cached', bioTa: 7 }))
    mocks.client = makeClient({ readError: { code: 'PGRST205', message: 'relation missing' } })
    const { settings, source } = await fetchSiteSettings()
    expect(source).toBe('local')
    expect(settings.announcement).toBe('cached')
    expect(settings.bioTa).toBe('') // invalid cached field -> default
    expect(mocks.reportError).toHaveBeenCalled()
  })

  it('falls back to the device copy when Supabase is unconfigured', async () => {
    store.set(LS_SETTINGS, JSON.stringify({ announcement: 'offline build' }))
    mocks.client = null
    const { settings, source } = await fetchSiteSettings()
    expect(source).toBe('local')
    expect(settings.announcement).toBe('offline build')
  })
})

describe('site settings — server write', () => {
  it('upserts by key with only known fields and caches the saved value', async () => {
    mocks.client = makeClient()
    const { settings, source } = await saveSiteSettings({
      announcement: 'Hello',
      pressPhotos: ['/assets/p.jpg', 'blob:abc'],
      previewImage: 'ftp://bad.example/x.jpg', // unsafe -> default
      extra: 'nope',
    })
    expect(source).toBe('server')
    expect(mocks.client.calls.upserts).toHaveLength(1)
    const { table, row, options } = mocks.client.calls.upserts[0]
    expect(table).toBe('site_settings')
    expect(options).toEqual({ onConflict: 'key' })
    expect(row.key).toBe('site')
    expect(row.value).not.toHaveProperty('extra')
    expect(row.value.pressPhotos).toEqual(['/assets/p.jpg'])
    expect(row.value.previewImage).toBe('/assets/nandha-og.jpg')
    expect(typeof row.value.updatedAt).toBe('string')
    expect(settings.announcement).toBe('Hello')
    expect(JSON.parse(store.get(LS_SETTINGS)).announcement).toBe('Hello')
  })

  it('a server failure throws and saves nothing locally', async () => {
    mocks.client = makeClient({ writeError: { code: '42501', message: 'new row violates row-level security policy' } })
    await expect(saveSiteSettings({ announcement: 'x' })).rejects.toMatchObject({ code: '42501' })
    expect(store.has(LS_SETTINGS)).toBe(false)
  })

  it('with Supabase unconfigured it saves to this device only (source local)', async () => {
    mocks.client = null
    const { settings, source } = await saveSiteSettings({ announcement: 'local' })
    expect(source).toBe('local')
    expect(settings.announcement).toBe('local')
    expect(JSON.parse(store.get(LS_SETTINGS)).announcement).toBe('local')
  })
})

describe('sanitizers', () => {
  it('sanitizeSiteSettings keeps only known, well-typed fields', () => {
    expect(sanitizeSiteSettings(null)).toBeNull()
    expect(sanitizeSiteSettings('x')).toBeNull()
    expect(sanitizeSiteSettings([])).toBeNull()
    expect(sanitizeSiteSettings({ bioEn: 'a', bioTa: {}, pressPhotos: 'x', other: 1 })).toEqual({ bioEn: 'a' })
    expect(sanitizeSiteSettings({ announcement: 'x'.repeat(501) })).toEqual({})
    expect(sanitizeSiteSettings({ previewImage: '//evil.example/x.jpg' })).toEqual({})
    expect(sanitizeSiteSettings({ previewImage: 'https://cdn.example.com/c.jpg' })).toEqual({
      previewImage: 'https://cdn.example.com/c.jpg',
    })
  })

  it('sanitizeSongOfDay requires a date string and a track id string', () => {
    expect(sanitizeSongOfDay(null)).toBeNull()
    expect(sanitizeSongOfDay({ date: 'Thu Dec 10 2026' })).toBeNull()
    expect(sanitizeSongOfDay({ date: 5, trackId: 'a' })).toBeNull()
    expect(sanitizeSongOfDay({ date: 'Thu Dec 10 2026', trackId: 'a', x: 1 })).toEqual({
      date: 'Thu Dec 10 2026',
      trackId: 'a',
    })
  })

  it('query keys are stable', () => {
    expect(SITE_SETTINGS_QUERY_KEY).toEqual(['site-settings', 'site'])
    expect(SONG_OF_DAY_QUERY_KEY).toEqual(['site-settings', 'song_of_day'])
  })
})

describe('Song of the Day — global override', () => {
  const day = new Date(2026, 11, 10, 12, 0, 0)
  const tracks = [
    { id: 'dev-1', status: 'published', genre: 'Devotional' },
    { id: 'love-1', status: 'published', genre: 'Love' },
  ]

  it('reads the server override and caches it', async () => {
    mocks.client = makeClient({ rows: { song_of_day: { date: day.toDateString(), trackId: 'love-1' } } })
    const { override, source } = await fetchSongOfDay()
    expect(source).toBe('server')
    expect(mocks.client.calls.reads).toEqual(['song_of_day'])
    expect(override).toEqual({ date: day.toDateString(), trackId: 'love-1' })
    expect(JSON.parse(store.get(LS_SOTD)).trackId).toBe('love-1')
    expect(getSongOfTheDayFrom(tracks, day, override).id).toBe('love-1')
  })

  it('no override on the server -> automatic pick, even with a stale device copy', async () => {
    store.set(LS_SOTD, JSON.stringify({ date: day.toDateString(), trackId: 'love-1' }))
    mocks.client = makeClient({ rows: {} })
    const { override, source } = await fetchSongOfDay()
    expect(source).toBe('server')
    expect(override).toBeNull()
    expect(loadSongOfDay()).toBeNull()
    expect(getSongOfTheDayFrom(tracks, day, override).id).toBe('dev-1')
  })

  it('an invalid server value is ignored (automatic pick)', async () => {
    mocks.client = makeClient({ rows: { song_of_day: { trackId: 123 } } })
    const { override } = await fetchSongOfDay()
    expect(override).toBeNull()
    expect(getSongOfTheDayFrom(tracks, day, override).id).toBe('dev-1')
  })

  it("an override for another day does not win (automatic pick)", () => {
    const yesterday = { date: new Date(2026, 11, 9).toDateString(), trackId: 'love-1' }
    expect(getSongOfTheDayFrom(tracks, day, yesterday).id).toBe('dev-1')
  })

  it('falls back to the device copy when the read fails', async () => {
    store.set(LS_SOTD, JSON.stringify({ date: day.toDateString(), trackId: 'love-1' }))
    mocks.client = makeClient({ readError: { message: 'Failed to fetch' } })
    const { override, source } = await fetchSongOfDay()
    expect(source).toBe('local')
    expect(override).toEqual({ date: day.toDateString(), trackId: 'love-1' })
  })

  it('saveSongOfDay upserts the global row', async () => {
    mocks.client = makeClient()
    const { override, source } = await saveSongOfDay('love-1', day)
    expect(source).toBe('server')
    expect(override).toEqual({ date: day.toDateString(), trackId: 'love-1' })
    const { row, options } = mocks.client.calls.upserts[0]
    expect(row).toEqual({ key: 'song_of_day', value: { date: day.toDateString(), trackId: 'love-1' } })
    expect(options).toEqual({ onConflict: 'key' })
    expect(loadSongOfDay()).toEqual(override)
  })

  it('saveSongOfDay throws on a server failure and keeps nothing locally', async () => {
    mocks.client = makeClient({ writeError: { message: 'Failed to fetch' } })
    await expect(saveSongOfDay('love-1', day)).rejects.toBeTruthy()
    expect(store.has(LS_SOTD)).toBe(false)
  })

  it('saveSongOfDay with Supabase unconfigured saves to this device only', async () => {
    mocks.client = null
    const { source } = await saveSongOfDay('love-1', day)
    expect(source).toBe('local')
    expect(JSON.parse(store.get(LS_SOTD)).trackId).toBe('love-1')
  })

  it('getSongOfTheDayFrom without an override argument keeps the old device-copy behaviour', () => {
    store.set(LS_SOTD, JSON.stringify({ date: day.toDateString(), trackId: 'love-1' }))
    expect(getSongOfTheDayFrom(tracks, day).id).toBe('love-1')
    expect(DEFAULT_IMAGE).toBe(`${SITE_URL}/assets/nandha-og.jpg`)
  })
})

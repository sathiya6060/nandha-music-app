// Data export (item 15): the exported shape — profile, liked
// tracks, follows, playlists with tracks, device-local data — and
// the honest play-history note. Server reads go through the
// injected client, so these tests prove the shape without a backend.
import { describe, it, expect, beforeEach } from 'vitest'
import { installDom } from './testHelpers.js'
import {
  buildDataExport,
  downloadDataExport,
  DATA_EXPORT_VERSION,
  PLAY_HISTORY_NOTE,
} from '../dataExport.js'

const USER = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'listener@example.test',
  created_at: '2026-11-01T10:00:00.000Z',
}

function tableMock(rows, error = null, calls = []) {
  const q = {
    select: (...args) => {
      calls.push(['select', ...args])
      return q
    },
    eq: (...args) => {
      calls.push(['eq', ...args])
      return q
    },
    order: (...args) => {
      calls.push(['order', ...args])
      return q
    },
    then(resolve) {
      resolve({ data: rows, error })
    },
  }
  return q
}

function mockClient({ user = USER, tables = {}, getUserError = null } = {}) {
  const calls = {}
  return {
    calls,
    auth: {
      getUser: async () => {
        if (getUserError) throw getUserError
        return { data: { user } }
      },
    },
    from: (table) => {
      calls[table] = calls[table] || []
      const spec = tables[table] || { rows: [] }
      return tableMock(spec.rows, spec.error || null, calls[table])
    },
  }
}

beforeEach(() => {
  installDom('https://nandhamusic.pages.dev/')
  localStorage.clear()
  localStorage.setItem('nandha-liked', JSON.stringify(['vaazhvinil-orumurayenum']))
  localStorage.setItem('nandha-lang-v2', JSON.stringify('ta'))
})

describe('buildDataExport (item 15)', () => {
  it('guest export: no account, empty library, local data included', async () => {
    const client = mockClient({ user: null })
    const data = await buildDataExport(client)
    expect(data.app).toBe('Nandha Music')
    expect(data.version).toBe(DATA_EXPORT_VERSION)
    expect(Date.parse(data.exportedAt)).not.toBeNaN()
    expect(data.account).toBeNull()
    expect(data.library).toEqual({
      likedTracks: [],
      followedArtists: [],
      playlists: [],
      recentSearches: [],
    })
    expect(data.local.liked).toEqual(['vaazhvinil-orumurayenum'])
    expect(data.local.language).toBe('ta')
    expect(data.playHistory).toEqual({ available: false, note: PLAY_HISTORY_NOTE })
  })

  it('signed-in export: account + library from the server', async () => {
    const client = mockClient({
      tables: {
        liked_tracks: {
          rows: [{ track_id: 'uuid-liked-1', liked_at: '2026-11-20T00:00:00Z' }],
        },
        followed_artists: {
          rows: [{ artist_id: 'uuid-artist-1', created_at: '2026-11-21T00:00:00Z' }],
        },
        playlists: {
          rows: [
            {
              id: 'uuid-pl-1',
              title_en: 'My Favourites',
              title_ta: null,
              created_at: '2026-11-22T00:00:00Z',
              playlist_tracks: [
                { track_id: 'uuid-t2', position: 1 },
                { track_id: 'uuid-t1', position: 0 },
              ],
            },
            {
              id: 'uuid-pl-2',
              title_en: null,
              title_ta: 'பக்தி',
              created_at: '2026-11-23T00:00:00Z',
              playlist_tracks: [],
            },
          ],
        },
      },
    })
    const data = await buildDataExport(client)
    expect(data.account).toEqual({
      id: USER.id,
      email: USER.email,
      createdAt: USER.created_at,
    })
    expect(data.library.likedTracks).toEqual([
      { track_id: 'uuid-liked-1', liked_at: '2026-11-20T00:00:00Z' },
    ])
    expect(data.library.followedArtists).toEqual([
      { artist_id: 'uuid-artist-1', created_at: '2026-11-21T00:00:00Z' },
    ])
    expect(data.library.playlists).toEqual([
      {
        id: 'uuid-pl-1',
        title: 'My Favourites',
        createdAt: '2026-11-22T00:00:00Z',
        tracks: [
          { trackId: 'uuid-t1', position: 0 },
          { trackId: 'uuid-t2', position: 1 },
        ],
      },
      {
        id: 'uuid-pl-2',
        title: 'பக்தி',
        createdAt: '2026-11-23T00:00:00Z',
        tracks: [],
      },
    ])
    // Reads are scoped to the caller — never another user's rows.
    expect(client.calls.liked_tracks).toContainEqual(['eq', 'user_id', USER.id])
    expect(client.calls.playlists).toContainEqual(['eq', 'owner_id', USER.id])
    expect(client.calls.playlists).toContainEqual(['eq', 'is_curated', false])
  })

  // Review #10 (10 Dec 2026): synced search history is exported too.
  it('signed-in export includes the synced recent searches, scoped to the caller', async () => {
    const client = mockClient({
      tables: {
        recent_searches: {
          rows: [
            { query: 'annamalaiyar', searched_at: '2026-12-01T00:00:00Z' },
            { query: 'murugan', searched_at: '2026-11-30T00:00:00Z' },
          ],
        },
      },
    })
    const data = await buildDataExport(client)
    expect(data.library.recentSearches).toEqual([
      { query: 'annamalaiyar', searched_at: '2026-12-01T00:00:00Z' },
      { query: 'murugan', searched_at: '2026-11-30T00:00:00Z' },
    ])
    expect(client.calls.recent_searches).toContainEqual(['select', 'query, searched_at'])
    expect(client.calls.recent_searches).toContainEqual(['eq', 'user_id', USER.id])
  })

  it('a failed recent_searches read is recorded and the export still completes', async () => {
    const client = mockClient({
      tables: {
        recent_searches: { rows: null, error: { message: 'relation does not exist' } },
        liked_tracks: { rows: [{ track_id: 'uuid-liked-1', liked_at: '2026-11-20T00:00:00Z' }] },
      },
    })
    const data = await buildDataExport(client)
    expect(data.library.recentSearches.error).toContain('relation does not exist')
    expect(data.library.likedTracks).toHaveLength(1)
  })

  it('a failed section records its error and the export still completes', async () => {
    const client = mockClient({
      tables: {
        liked_tracks: { rows: null, error: { message: 'relation does not exist' } },
        followed_artists: { rows: [{ artist_id: 'uuid-a', created_at: '2026-11-21T00:00:00Z' }] },
      },
    })
    const data = await buildDataExport(client)
    expect(data.library.likedTracks.error).toContain('relation does not exist')
    expect(data.library.followedArtists).toHaveLength(1)
    expect(data.library.playlists).toEqual([])
    expect(data.account.email).toBe(USER.email)
  })

  it('null client (unconfigured backend) exports local data only, never throws', async () => {
    const data = await buildDataExport(null)
    expect(data.account).toBeNull()
    expect(data.local.liked).toEqual(['vaazhvinil-orumurayenum'])
  })

  it('a getUser failure is treated as a guest, not a crash', async () => {
    const client = mockClient({ getUserError: new Error('offline') })
    const data = await buildDataExport(client)
    expect(data.account).toBeNull()
    expect(data.local.liked).toEqual(['vaazhvinil-orumurayenum'])
  })

  it('play history is honestly unavailable, never an invented empty list', async () => {
    const data = await buildDataExport(mockClient())
    expect(data.playHistory.available).toBe(false)
    expect(data.playHistory.note).toMatch(/anonymous totals/)
  })
})

describe('downloadDataExport', () => {
  it('downloads the built export as nandha-music-data.json', async () => {
    let capturedBlob = null
    globalThis.URL.createObjectURL = (blob) => {
      capturedBlob = blob
      return 'blob:fake'
    }
    globalThis.URL.revokeObjectURL = () => {}
    const data = await buildDataExport(mockClient({ user: null }))
    expect(downloadDataExport(data)).toBe(true)
    expect(capturedBlob).not.toBeNull()
    const parsed = JSON.parse(await capturedBlob.text())
    expect(parsed.app).toBe('Nandha Music')
    expect(parsed.local.liked).toEqual(['vaazhvinil-orumurayenum'])
    const anchor = document.querySelector('a[download="nandha-music-data.json"]')
    expect(anchor).toBeNull() // the temporary anchor is removed after click
  })
})

// User-playlist CRUD (backlog item #3) — pure localStorage logic.
// Guests stay local-only; signed-in users sync via userLibrary's
// syncPlaylists (mocked here — the sync path is covered by the
// mocked-sync assertions + the e2e signed-in test, which uses a
// mocked Supabase session where no real account is available).
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../userLibrary.js', () => ({
  syncPlaylists: vi.fn(async () => ({ ok: true })),
  deleteRemotePlaylist: vi.fn(async () => ({ ok: true })),
}))

import { syncPlaylists, deleteRemotePlaylist } from '../userLibrary.js'
import {
  USER_PLAYLISTS_KEY,
  getUserPlaylists,
  saveUserPlaylists,
  createPlaylist,
  createPlaylistWithTrack,
  renamePlaylist,
  deletePlaylist,
  addTrackToPlaylist,
  removeTrackFromPlaylist,
  reorderPlaylistTracks,
} from '../userPlaylists.js'

function stubStorage() {
  const store = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  })
  const dispatched = []
  vi.stubGlobal('window', { dispatchEvent: (e) => dispatched.push(e.type) })
  return { store, dispatched }
}

describe('getUserPlaylists / saveUserPlaylists', () => {
  beforeEach(() => {
    stubStorage()
    vi.clearAllMocks()
  })

  it('returns [] when nothing is stored, and round-trips a list', () => {
    expect(getUserPlaylists()).toEqual([])
    saveUserPlaylists([{ id: 'user-1', title: 'Mix', trackIds: [] }])
    expect(getUserPlaylists()).toEqual([{ id: 'user-1', title: 'Mix', trackIds: [] }])
  })

  it('returns [] on corrupt JSON instead of throwing', () => {
    localStorage.setItem(USER_PLAYLISTS_KEY, 'not-json{')
    expect(getUserPlaylists()).toEqual([])
  })

  it('saveUserPlaylists notifies listeners via nandha-playlists-changed', () => {
    const { dispatched } = stubStorage()
    saveUserPlaylists([])
    expect(dispatched).toContain('nandha-playlists-changed')
  })
})

describe('createPlaylist', () => {
  beforeEach(() => {
    stubStorage()
    vi.clearAllMocks()
  })

  it('creates a user playlist with a trimmed title and empty tracks', () => {
    const result = createPlaylist('  Road Mix  ')
    expect(result.error).toBeUndefined()
    expect(result.playlist.title).toBe('Road Mix')
    expect(result.playlist.isUser).toBe(true)
    expect(result.playlist.trackIds).toEqual([])
    expect(getUserPlaylists()).toHaveLength(1)
  })

  it('rejects an empty title and stores nothing', () => {
    const result = createPlaylist('   ')
    expect(result.error).toBe('nameRequired')
    expect(result.playlist).toBeUndefined()
    expect(getUserPlaylists()).toEqual([])
  })

  it('rejects a title over 80 characters', () => {
    const result = createPlaylist('x'.repeat(81))
    expect(result.error).toBe('nameTooLong')
    expect(getUserPlaylists()).toEqual([])
  })

  it('syncs the new playlist for signed-in users', () => {
    createPlaylist('Road Mix')
    expect(syncPlaylists).toHaveBeenCalled()
  })
})

describe('createPlaylistWithTrack', () => {
  beforeEach(() => {
    stubStorage()
    vi.clearAllMocks()
  })

  it('creates the playlist with the track already in it', () => {
    const result = createPlaylistWithTrack('Devotional', 'vaazhvinil-orumurayenum')
    expect(result.error).toBeUndefined()
    expect(result.playlist.trackIds).toEqual(['vaazhvinil-orumurayenum'])
  })

  it('rejects an empty title without creating anything', () => {
    expect(createPlaylistWithTrack('', 'vaazhvinil-orumurayenum').error).toBe('nameRequired')
    expect(getUserPlaylists()).toEqual([])
  })
})

describe('addTrackToPlaylist', () => {
  beforeEach(() => {
    stubStorage()
    vi.clearAllMocks()
    createPlaylist('Road Mix')
  })

  it('adds a track to an existing playlist', () => {
    const id = getUserPlaylists()[0].id
    expect(addTrackToPlaylist(id, 'marakka-mudiyuma')).toBe('added')
    expect(getUserPlaylists()[0].trackIds).toEqual(['marakka-mudiyuma'])
  })

  it('does not duplicate a track that is already in the playlist', () => {
    const id = getUserPlaylists()[0].id
    addTrackToPlaylist(id, 'marakka-mudiyuma')
    expect(addTrackToPlaylist(id, 'marakka-mudiyuma')).toBe('already')
    expect(getUserPlaylists()[0].trackIds).toEqual(['marakka-mudiyuma'])
  })

  it('reports missing for an unknown playlist id', () => {
    expect(addTrackToPlaylist('nope', 'marakka-mudiyuma')).toBe('missing')
  })

  it('syncs the mutation for signed-in users', () => {
    const id = getUserPlaylists()[0].id
    addTrackToPlaylist(id, 'marakka-mudiyuma')
    expect(syncPlaylists).toHaveBeenCalled()
  })
})

describe('removeTrackFromPlaylist', () => {
  beforeEach(() => {
    stubStorage()
    vi.clearAllMocks()
    const created = createPlaylistWithTrack('Road Mix', 'marakka-mudiyuma')
    addTrackToPlaylist(created.playlist.id, 'vaazhvinil-orumurayenum')
  })

  it('removes only the named track, keeping the rest in order', () => {
    const id = getUserPlaylists()[0].id
    expect(removeTrackFromPlaylist(id, 'marakka-mudiyuma')).toBe('removed')
    expect(getUserPlaylists()[0].trackIds).toEqual(['vaazhvinil-orumurayenum'])
  })

  it('reports missing when the track is not in the playlist', () => {
    const id = getUserPlaylists()[0].id
    expect(removeTrackFromPlaylist(id, 'not-there')).toBe('missing')
    expect(getUserPlaylists()[0].trackIds).toHaveLength(2)
  })

  it('reports missing for an unknown playlist id', () => {
    expect(removeTrackFromPlaylist('nope', 'marakka-mudiyuma')).toBe('missing')
  })
})

describe('renamePlaylist', () => {
  beforeEach(() => {
    stubStorage()
    vi.clearAllMocks()
    createPlaylist('Old Name')
  })

  it('renames with a trimmed title', () => {
    const id = getUserPlaylists()[0].id
    expect(renamePlaylist(id, '  New Name  ')).toBe('renamed')
    expect(getUserPlaylists()[0].title).toBe('New Name')
  })

  it('rejects an empty title and keeps the old one', () => {
    const id = getUserPlaylists()[0].id
    expect(renamePlaylist(id, '   ')).toBe('nameRequired')
    expect(getUserPlaylists()[0].title).toBe('Old Name')
  })

  it('rejects a title over 80 characters', () => {
    const id = getUserPlaylists()[0].id
    expect(renamePlaylist(id, 'x'.repeat(81))).toBe('nameTooLong')
    expect(getUserPlaylists()[0].title).toBe('Old Name')
  })

  it('reports missing for an unknown playlist id', () => {
    expect(renamePlaylist('nope', 'New Name')).toBe('missing')
  })

  it('syncs the rename for signed-in users', () => {
    const id = getUserPlaylists()[0].id
    renamePlaylist(id, 'New Name')
    expect(syncPlaylists).toHaveBeenCalled()
  })
})

describe('deletePlaylist', () => {
  beforeEach(() => {
    stubStorage()
    vi.clearAllMocks()
    createPlaylist('To Delete')
    createPlaylist('Keep Me')
  })

  it('deletes only the named playlist', () => {
    const id = getUserPlaylists()[0].id
    expect(deletePlaylist(id)).toBe('deleted')
    expect(getUserPlaylists().map((p) => p.title)).toEqual(['Keep Me'])
  })

  it('reports missing for an unknown playlist id', () => {
    expect(deletePlaylist('nope')).toBe('missing')
    expect(getUserPlaylists()).toHaveLength(2)
  })

  it('syncs the delete for signed-in users', () => {
    const id = getUserPlaylists()[0].id
    deletePlaylist(id)
    // 9 Dec 2026 fix (P1-9): delete writes through to the remote row.
    expect(deleteRemotePlaylist).toHaveBeenCalledWith(id)
  })
})

describe('reorderPlaylistTracks', () => {
  beforeEach(() => {
    stubStorage()
    vi.clearAllMocks()
    const created = createPlaylistWithTrack('Road Mix', 'a')
    addTrackToPlaylist(created.playlist.id, 'b')
    addTrackToPlaylist(created.playlist.id, 'c')
  })

  it('persists a reordered id list', () => {
    const id = getUserPlaylists()[0].id
    expect(reorderPlaylistTracks(id, ['c', 'a', 'b'])).toBe('reordered')
    expect(getUserPlaylists()[0].trackIds).toEqual(['c', 'a', 'b'])
  })

  it('rejects an order that drops or adds tracks', () => {
    const id = getUserPlaylists()[0].id
    expect(reorderPlaylistTracks(id, ['c', 'a'])).toBe('invalid')
    expect(reorderPlaylistTracks(id, ['c', 'a', 'b', 'd'])).toBe('invalid')
    expect(getUserPlaylists()[0].trackIds).toEqual(['a', 'b', 'c'])
  })

  it('reports missing for an unknown playlist id', () => {
    expect(reorderPlaylistTracks('nope', ['a'])).toBe('missing')
  })
})

describe('userPlaylists mutation boundaries (Stryker full-list)', () => {
  beforeEach(() => { stubStorage(); vi.clearAllMocks() })
  it('title exactly 80 ok, 81 rejected, numeric title stringified', () => {
    expect(createPlaylist('x'.repeat(80)).playlist.title).toHaveLength(80)
    expect(createPlaylist('x'.repeat(81))).toEqual({ error: 'nameTooLong' })
    expect(createPlaylist(123).playlist.title).toBe('123')
    expect(createPlaylist('   ')).toEqual({ error: 'nameRequired' })
  })
  it('created playlist shape exact + unique ids', () => {
    const a = createPlaylist('A').playlist
    const b = createPlaylist('B').playlist
    expect(a).toMatchObject({ title: 'A', description: '', cover: null, trackIds: [], isUser: true })
    expect(a.id).toMatch(/^user-\d+-[a-z0-9]+$/)
    expect(a.id).not.toBe(b.id)
    expect(createPlaylistWithTrack('C', null).playlist.trackIds).toEqual([])
    expect(createPlaylistWithTrack('D', 42).playlist.trackIds).toEqual(['42'])
  })
  it('add/remove/rename/delete sync + exact statuses, other playlists untouched', () => {
    const a = createPlaylistWithTrack('A', 't1').playlist
    const b = createPlaylist('B').playlist
    expect(addTrackToPlaylist(a.id, 't2')).toBe('added')
    expect(addTrackToPlaylist(a.id, 't2')).toBe('already')
    expect(getUserPlaylists().find((p) => p.id === b.id).trackIds).toEqual([])
    expect(removeTrackFromPlaylist(a.id, 't1')).toBe('removed')
    expect(renamePlaylist(a.id, ' A2 ')).toBe('renamed')
    expect(getUserPlaylists().find((p) => p.id === a.id).title).toBe('A2')
    expect(deletePlaylist(a.id)).toBe('deleted')
    expect(deletePlaylist(a.id)).toBe('missing')
    expect(syncPlaylists).toHaveBeenCalled()
    expect(deleteRemotePlaylist).toHaveBeenCalledWith(a.id)
  })
  it('reorder permutation exact: duplicate/drop/add invalid, nothing written', () => {
    const a = createPlaylistWithTrack('A', 't1').playlist
    addTrackToPlaylist(a.id, 't2')
    expect(reorderPlaylistTracks(a.id, ['t2', 't1'])).toBe('reordered')
    expect(reorderPlaylistTracks(a.id, ['t2', 't2'])).toBe('invalid')
    expect(reorderPlaylistTracks(a.id, ['t2'])).toBe('invalid')
    expect(reorderPlaylistTracks(a.id, ['t2', 't1', 't3'])).toBe('invalid')
    expect(reorderPlaylistTracks(a.id, null)).toBe('invalid')
    expect(getUserPlaylists()[0].trackIds).toEqual(['t2', 't1'])
  })
  it('non-array stored value reads []', () => {
    localStorage.setItem(USER_PLAYLISTS_KEY, '{"x":1}')
    expect(getUserPlaylists()).toEqual([])
    localStorage.setItem(USER_PLAYLISTS_KEY, '')
    expect(getUserPlaylists()).toEqual([])
  })
})

// Item 8 (OCR fix, 27 Nov 2026): a failed playlist_tracks read during
// the sign-in merge must NOT wipe the playlist. Before the fix the
// error was ignored, an empty local copy was created, and the
// trailing syncPlaylists() then deleted the remote tracks.
import { describe, expect, it, beforeEach, vi } from 'vitest'

const shared = vi.hoisted(() => ({ calls: [], results: new Map() }))
const calls = shared.calls
const results = shared.results

function query(table, result) {
  const q = {
    select: (...a) => { calls.push([table, 'select', ...a]); return q },
    eq: (...a) => { calls.push([table, 'eq', ...a]); return q },
    order: (...a) => { calls.push([table, 'order', ...a]); return q },
    in: (...a) => { calls.push([table, 'in', ...a]); return q },
    upsert: (...a) => { calls.push([table, 'upsert', ...a]); return q },
    insert: (...a) => { calls.push([table, 'insert', ...a]); return q },
    update: (...a) => { calls.push([table, 'update', ...a]); return q },
    delete: (...a) => { calls.push([table, 'delete', ...a]); return q },
    single: (...a) => { calls.push([table, 'single', ...a]); return q },
    then: (res, rej) => Promise.resolve(result).then(res, rej),
  }
  return q
}

vi.mock('../supabase.js', () => ({
  supabase: { from: (table) => query(table, shared.results.get(table) || { data: [], error: null }) },
  isSupabaseConfigured: true,
}))
vi.mock('../supabaseCatalog.js', () => ({
  resolveTrackDbIds: async () => new Map(),
}))

import { syncAllOnSignIn, clearSyncUser, pruneLikedIds, syncPlaylists, syncFollow, syncLike } from '../userLibrary.js'

function stubStorage() {
  const store = new Map()
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    get length() { return store.size },
    key: (i) => [...store.keys()][i] ?? null,
  }
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('window', { dispatchEvent: () => {} })
  return store
}

describe('like tombstones + chunked id lookups (13 Dec 2026)', () => {
  const USER = { id: '11111111-2222-3333-4444-555555555555' }
  const SLUG = 'song-one'
  const SONG_UUID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
  beforeEach(() => {
    calls.length = 0
    results.clear()
    clearSyncUser()
    stubStorage()
  })

  async function signIn(remoteLikes) {
    results.set('liked_tracks', { data: remoteLikes, error: null })
    results.set('followed_artists', { data: [], error: null })
    results.set('playlists', { data: [], error: null })
    results.set('tracks', { data: [{ id: SONG_UUID, slug: SLUG }], error: null })
    return syncAllOnSignIn(USER)
  }

  it('an unlike whose remote delete never landed is not pulled back on the next sign-in', async () => {
    const store = stubStorage()
    store.set('nandha-liked', JSON.stringify([SLUG]))
    await signIn([{ track_id: SONG_UUID }])

    // Unlike locally, remote cannot resolve/delete (offline).
    store.set('nandha-liked', JSON.stringify([]))
    const res = await syncLike(SLUG, false)
    expect(res.ok).toBe(false)
    expect(JSON.parse(store.get('nandha-like-tombstones'))[USER.id]).toEqual([SLUG])

    // Next sign-in: the server still lists the like.
    clearSyncUser()
    calls.length = 0
    const summary = await signIn([{ track_id: SONG_UUID }])
    expect(summary.ok).toBe(true)
    expect(JSON.parse(store.get('nandha-liked') || '[]')).not.toContain(SLUG)
  })

  it('liking again clears the tombstone', async () => {
    const store = stubStorage()
    await signIn([])
    await syncLike(SLUG, false)
    expect(store.has('nandha-like-tombstones')).toBe(true)
    await syncLike(SLUG, true)
    expect(store.has('nandha-like-tombstones')).toBe(false)
  })

  it('tombstones are per user', async () => {
    const store = stubStorage()
    store.set('nandha-like-tombstones', JSON.stringify({ '99999999-2222-3333-4444-555555555555': [SLUG] }))
    store.set('nandha-liked', JSON.stringify([]))
    await signIn([{ track_id: SONG_UUID }])
    expect(JSON.parse(store.get('nandha-liked') || '[]')).toContain(SLUG)
  })

  it('looks up remote like slugs in chunks of at most 100 ids', async () => {
    const store = stubStorage()
    store.set('nandha-liked', JSON.stringify([]))
    const many = Array.from({ length: 250 }, (_, i) => ({
      track_id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    }))
    await signIn(many)
    const inCalls = calls.filter(([t, m, col]) => t === 'tracks' && m === 'in' && col === 'id')
    expect(inCalls.length).toBe(3)
    for (const c of inCalls) expect(c[3] === undefined ? c[2] : c[3]).toBeDefined()
    expect(inCalls.every((c) => c[3].length <= 100)).toBe(true)
  })
})

describe('syncAllOnSignIn playlist pull', () => {
  beforeEach(() => {
    calls.length = 0
    results.clear()
    clearSyncUser()
    stubStorage()
  })

  it('skips a playlist whose tracks fail to read — nothing is wiped', async () => {
    const store = stubStorage()
    const user = { id: '11111111-2222-3333-4444-555555555555' }
    results.set('liked_tracks', { data: [], error: null })
    results.set('followed_artists', { data: [], error: null })
    results.set('playlists', {
      data: [{ id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', title_en: 'Mine', title_ta: null }],
      error: null,
    })
    // The tracks read fails (network flake): the playlist must be
    // left alone on both sides — no empty local copy, no remote delete.
    results.set('playlist_tracks', { data: null, error: { code: 'PGRST000', message: 'boom' } })

    const summary = await syncAllOnSignIn(user)

    expect(summary.ok).toBe(true)
    expect(store.has('nandha-user-playlists')).toBe(false)
    expect(store.has('nandha-playlist-remote-ids')).toBe(false)
    const deletes = calls.filter(([t, m]) => t === 'playlist_tracks' && m === 'delete')
    expect(deletes).toEqual([])
  })

  // M13: a sign-out mid-merge must cancel the merge — the old code
  // kept awaiting and wrote the signed-out user's remote likes into
  // localStorage (cross-account contamination).
  it('sign-out mid-merge aborts it — nothing is written locally', async () => {
    const store = stubStorage()
    const user = { id: '11111111-2222-3333-4444-555555555555' }
    // One remote like that would merge into localStorage if the
    // merge ran to completion.
    results.set('liked_tracks', {
      data: [{ track_id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }],
      error: null,
    })
    results.set('followed_artists', { data: [], error: null })
    results.set('playlists', { data: [], error: null })

    const merging = syncAllOnSignIn(user)
    // Sign out before any awaited query resolves.
    clearSyncUser()
    const summary = await merging

    expect(summary).toEqual({ ok: false, reason: 'aborted' })
    expect(store.has('nandha-liked')).toBe(false)
    expect(store.has('nandha-followed-artists')).toBe(false)
    expect(store.has('nandha-user-playlists')).toBe(false)
  })

  it('a second sign-in supersedes the first merge', async () => {
    const store = stubStorage()
    const first = { id: '11111111-2222-3333-4444-555555555555' }
    const second = { id: '22222222-3333-4444-5555-666666666666' }
    results.set('liked_tracks', { data: [], error: null })
    results.set('followed_artists', { data: [], error: null })
    results.set('playlists', { data: [], error: null })

    const firstMerge = syncAllOnSignIn(first)
    const secondSummary = await syncAllOnSignIn(second)
    const firstSummary = await firstMerge

    expect(firstSummary).toEqual({ ok: false, reason: 'aborted' })
    expect(secondSummary.ok).toBe(true)
    expect(store.has('nandha-liked')).toBe(false)
  })
})

describe('pruneLikedIds (#8/H11)', () => {
  beforeEach(() => {
    calls.length = 0
    results.clear()
    clearSyncUser()
    stubStorage()
  })

  it('drops only ids missing from the catalog', () => {
    const store = stubStorage()
    store.set('nandha-liked', JSON.stringify(['vaazhvinil-orumurayenum', 'deleted-track', 'another-gone']))
    const removed = pruneLikedIds(['vaazhvinil-orumurayenum', 'malaiyoram-veesiya-kaatre'])
    expect(removed.sort()).toEqual(['another-gone', 'deleted-track'])
    expect(JSON.parse(store.get('nandha-liked'))).toEqual(['vaazhvinil-orumurayenum'])
  })

  it('is a no-op when everything is in the catalog', () => {
    const store = stubStorage()
    store.set('nandha-liked', JSON.stringify(['vaazhvinil-orumurayenum']))
    expect(pruneLikedIds(['vaazhvinil-orumurayenum'])).toEqual([])
    expect(JSON.parse(store.get('nandha-liked'))).toEqual(['vaazhvinil-orumurayenum'])
  })
})

// Review #13: overlapping syncPlaylists() calls used to run in
// parallel — both saw no remote mapping and INSERTed the playlist
// twice. They now run one at a time (a call made mid-run triggers one
// trailing run, which sees the mapping the first run wrote).
describe('syncPlaylists is serialised (review #13)', () => {
  beforeEach(() => {
    calls.length = 0
    results.clear()
    clearSyncUser()
    stubStorage()
  })

  it('two overlapping calls create the remote playlist once', async () => {
    const store = stubStorage()
    const user = { id: '11111111-2222-3333-4444-555555555555' }
    results.set('liked_tracks', { data: [], error: null })
    results.set('followed_artists', { data: [], error: null })
    results.set('playlists', { data: [], error: null })
    await syncAllOnSignIn(user)

    store.set('nandha-user-playlists', JSON.stringify([
      { id: 'user-1', title: 'Mine', trackIds: [] },
    ]))
    results.set('playlists', { data: { id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }, error: null })
    calls.length = 0

    const [first, second] = await Promise.all([syncPlaylists(), syncPlaylists()])

    const inserts = calls.filter(([t, m]) => t === 'playlists' && m === 'insert')
    expect(inserts).toHaveLength(1)
    // The trailing run saw the mapping and updated instead.
    const updates = calls.filter(([t, m]) => t === 'playlists' && m === 'update')
    expect(updates).toHaveLength(1)
    expect(first).toEqual({ ok: true })
    expect(second).toEqual({ ok: true })
    clearSyncUser()
    stubStorage()
  })
})

// Follow sync (10 Dec 2026): an unfollow must never be resurrected by
// the next sign-in merge (same bug class as playlists P1-9 / recents
// P2-3), and follow -> unfollow taps must reach the server in order.
describe('follow sync: unfollow write-through + ordering', () => {
  const USER = { id: '11111111-2222-3333-4444-555555555555' }
  const ARTIST = '99999999-8888-7777-6666-555555555555'

  beforeEach(() => {
    calls.length = 0
    results.clear()
    clearSyncUser()
    stubStorage()
  })

  async function signIn(remoteFollows = []) {
    results.set('liked_tracks', { data: [], error: null })
    results.set('followed_artists', { data: remoteFollows, error: null })
    results.set('playlists', { data: [], error: null })
    return syncAllOnSignIn(USER)
  }

  it('an unfollow whose remote delete failed is not pulled back on the next sign-in', async () => {
    const store = stubStorage()
    store.set('nandha-followed-artists', JSON.stringify([ARTIST]))
    await signIn([{ artist_id: ARTIST }])

    // Unfollow locally (what Artist.jsx toggleFollow does), then the
    // remote delete fails (offline).
    store.set('nandha-followed-artists', JSON.stringify([]))
    results.set('followed_artists', { data: null, error: { code: 'PGRST000', message: 'offline' } })
    const res = await syncFollow(ARTIST, false)
    expect(res.ok).toBe(false)
    expect(JSON.parse(store.get('nandha-follow-tombstones'))[USER.id]).toEqual([ARTIST])

    // Next sign-in: the server still lists the artist.
    clearSyncUser()
    calls.length = 0
    const summary = await signIn([{ artist_id: ARTIST }])

    expect(summary.ok).toBe(true)
    expect(JSON.parse(store.get('nandha-followed-artists') || '[]')).not.toContain(ARTIST)
    // The delete was retried and, once confirmed, the tombstone cleared.
    const deletes = calls.filter(([t, m]) => t === 'followed_artists' && m === 'delete')
    expect(deletes).toHaveLength(1)
    const upserts = calls.filter(([t, m]) => t === 'followed_artists' && m === 'upsert')
    expect(upserts).toEqual([])
    expect(store.has('nandha-follow-tombstones')).toBe(false)
  })

  it('an unfollow made while the merge is running is not re-added by it', async () => {
    const store = stubStorage()
    store.set('nandha-followed-artists', JSON.stringify([ARTIST]))
    await signIn([{ artist_id: ARTIST }])

    // Second merge starts (e.g. token refresh); the user unfollows
    // before its SELECT returns, which still lists the artist.
    calls.length = 0
    const merging = signIn([{ artist_id: ARTIST }])
    store.set('nandha-followed-artists', JSON.stringify([]))
    await syncFollow(ARTIST, false)
    const summary = await merging

    expect(summary.ok).toBe(true)
    expect(JSON.parse(store.get('nandha-followed-artists'))).not.toContain(ARTIST)
    const upserts = calls.filter(([t, m]) => t === 'followed_artists' && m === 'upsert')
    expect(upserts).toEqual([])
  })

  it('tombstones are per user — another account keeps its follow', async () => {
    const store = stubStorage()
    // A fresh artist id: the in-memory session unfollows from the
    // tests above (same user) must not leak into this one.
    const OTHER = '77777777-6666-5555-4444-333333333333'
    store.set('nandha-follow-tombstones', JSON.stringify({
      '22222222-3333-4444-5555-666666666666': [OTHER],
    }))
    await signIn([{ artist_id: OTHER }])
    expect(JSON.parse(store.get('nandha-followed-artists'))).toEqual([OTHER])
    const deletes = calls.filter(([t, m]) => t === 'followed_artists' && m === 'delete')
    expect(deletes).toEqual([])
  })

  it('follow then unfollow: the delete is not sent before the upsert settled', async () => {
    stubStorage()
    await signIn([])
    calls.length = 0
    let release
    const gate = new Promise((r) => { release = r })
    results.set('followed_artists', gate)

    const first = syncFollow(ARTIST, true)
    const second = syncFollow(ARTIST, false)
    await new Promise((r) => setTimeout(r, 0))
    const methods = () => calls
      .filter(([t, m]) => t === 'followed_artists' && (m === 'upsert' || m === 'delete'))
      .map(([, m]) => m)
    expect(methods()).toEqual(['upsert'])

    release({ data: null, error: null })
    await first
    await second
    expect(methods()).toEqual(['upsert', 'delete'])
  })
})

// N+1 batch fix (16 Dec 2026): the sign-in merge must not issue one
// request per like/artist/playlist — chunked `.in()` batches only.
describe('sign-in merge batches (N+1 regression gate)', () => {
  const USER = { id: '11111111-2222-3333-4444-555555555555' }
  const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  beforeEach(() => {
    calls.length = 0
    results.clear()
    clearSyncUser()
    stubStorage()
  })

  it('deletes tombstoned likes and follows in one batch each, pushes follows in one upsert', async () => {
    const store = stubStorage()
    const likeUuids = [uuid(1), uuid(2), uuid(3)]
    store.set('nandha-liked', JSON.stringify([]))
    store.set('nandha-like-tombstones', JSON.stringify({ [USER.id]: ['s1', 's2', 's3'] }))
    store.set('nandha-followed-artists', JSON.stringify([uuid(21), uuid(22)]))
    store.set('nandha-follow-tombstones', JSON.stringify({ [USER.id]: [uuid(11), uuid(12)] }))
    results.set('liked_tracks', { data: likeUuids.map((track_id) => ({ track_id })), error: null })
    results.set('tracks', {
      data: likeUuids.map((id, i) => ({ id, slug: `s${i + 1}` })),
      error: null,
    })
    results.set('followed_artists', {
      data: [{ artist_id: uuid(11) }, { artist_id: uuid(12) }],
      error: null,
    })
    results.set('playlists', { data: [], error: null })

    const summary = await syncAllOnSignIn(USER)
    expect(summary.ok).toBe(true)
    const likeDeletes = calls.filter(([t, m]) => t === 'liked_tracks' && m === 'delete')
    expect(likeDeletes).toHaveLength(1)
    const likeIn = calls.filter(([t, m, col]) => t === 'liked_tracks' && m === 'in' && col === 'track_id')
    expect(likeIn).toHaveLength(1)
    expect(likeIn[0][3].sort()).toEqual([...likeUuids].sort())
    expect(store.has('nandha-like-tombstones')).toBe(false)
    const followDeletes = calls.filter(([t, m]) => t === 'followed_artists' && m === 'delete')
    expect(followDeletes).toHaveLength(1)
    const followUpserts = calls.filter(([t, m]) => t === 'followed_artists' && m === 'upsert')
    expect(followUpserts).toHaveLength(1)
    expect(followUpserts[0][2]).toHaveLength(2)
  })

  it('pulls every unmapped playlist tracks in one read and groups them', async () => {
    const store = stubStorage()
    const pids = [uuid(31), uuid(32), uuid(33)]
    results.set('liked_tracks', { data: [], error: null })
    results.set('followed_artists', { data: [], error: null })
    results.set('playlists', {
      data: pids.map((id, i) => ({ id, title_en: `P${i + 1}`, title_ta: null })),
      error: null,
    })
    results.set('playlist_tracks', {
      data: [
        { playlist_id: pids[0], track_id: uuid(41), position: 0 },
        { playlist_id: pids[0], track_id: uuid(42), position: 1 },
        { playlist_id: pids[2], track_id: uuid(43), position: 0 },
      ],
      error: null,
    })
    results.set('tracks', {
      data: [
        { id: uuid(41), slug: 'a' },
        { id: uuid(42), slug: 'b' },
        { id: uuid(43), slug: 'c' },
      ],
      error: null,
    })

    const summary = await syncAllOnSignIn(USER)
    expect(summary.ok).toBe(true)
    const reads = calls.filter(([t, m, col]) => t === 'playlist_tracks' && m === 'in' && col === 'playlist_id')
    expect(reads).toHaveLength(1)
    expect(reads[0][3]).toEqual(pids)
    const local = JSON.parse(store.get('nandha-user-playlists'))
    expect(local.map((p) => p.trackIds)).toEqual([['a', 'b'], [], ['c']])
  })
})

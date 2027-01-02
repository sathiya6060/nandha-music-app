// Sign-out library leak (2 Jan 2027): the shared localStorage keys
// (likes, follows, playlists, recent searches) carry no owner, so on
// a shared device the next account used to inherit — and at its
// sign-in merge, upload — the previous account's library whenever
// the player-side clear did not run (direct account switch, session
// expiry, blocked restore). The library now records its owner and
// clears before any other account can merge it.
import { readFileSync } from 'node:fs'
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
  resolveTrackDbIds: async (ids) =>
    new Map((ids || []).map((id) => [id, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'])),
}))

import { syncAllOnSignIn, clearSyncUser } from '../userLibrary.js'

const USER_A = { id: '11111111-2222-3333-4444-555555555555' }
const USER_B = { id: '22222222-3333-4444-5555-666666666666' }
const ARTIST = '99999999-8888-7777-6666-555555555555'
const LIBRARY_KEYS = [
  'nandha-liked',
  'nandha-followed-artists',
  'nandha-user-playlists',
  'nandha-playlist-remote-ids',
  'nandha-recent-searches',
]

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

function seedLibrary(store, owner) {
  store.set('nandha-liked', JSON.stringify(['song-one']))
  store.set('nandha-followed-artists', JSON.stringify([ARTIST]))
  store.set('nandha-user-playlists', JSON.stringify([
    { id: 'user-1', title: 'Mine', trackIds: ['song-one'] },
  ]))
  store.set('nandha-playlist-remote-ids', JSON.stringify({ 'user-1': ARTIST }))
  store.set('nandha-recent-searches', JSON.stringify(['murugan']))
  if (owner) store.set('nandha-library-owner', owner)
}

function emptyRemote() {
  results.set('liked_tracks', { data: [], error: null })
  results.set('followed_artists', { data: [], error: null })
  results.set('playlists', { data: [], error: null })
}

describe('sign-out library leak', () => {
  beforeEach(() => {
    calls.length = 0
    results.clear()
    stubStorage()
    clearSyncUser()
    calls.length = 0
  })

  it('sign-out clears likes, follows, playlists and recents, keeps tombstones', async () => {
    const store = stubStorage()
    emptyRemote()
    await syncAllOnSignIn(USER_A)
    seedLibrary(store, USER_A.id)
    store.set('nandha-like-tombstones', JSON.stringify({ [USER_A.id]: ['gone'] }))
    store.set('nandha-lang-v2', 'ta')

    clearSyncUser()

    for (const key of LIBRARY_KEYS) expect(store.has(key), key).toBe(false)
    expect(store.get('nandha-library-owner')).toBe('guest')
    // Per-user tombstones survive: they are keyed by account and the
    // next sign-in of the same account still needs them.
    expect(store.has('nandha-like-tombstones')).toBe(true)
    expect(store.get('nandha-lang-v2')).toBe('ta')
  })

  it('a direct account switch inherits nothing and uploads nothing of the old account', async () => {
    const store = stubStorage()
    emptyRemote()
    await syncAllOnSignIn(USER_A)
    seedLibrary(store, USER_A.id)
    calls.length = 0

    const summary = await syncAllOnSignIn(USER_B)

    expect(summary.ok).toBe(true)
    for (const key of LIBRARY_KEYS) expect(store.has(key), key).toBe(false)
    expect(store.get('nandha-library-owner')).toBe(USER_B.id)
    const writes = calls.filter(([, m]) => m === 'upsert' || m === 'insert')
    expect(writes).toEqual([])
  })

  it('an expired or blocked restore (owner marker, no live user) still clears', () => {
    const store = stubStorage()
    seedLibrary(store, USER_A.id)

    clearSyncUser()

    for (const key of LIBRARY_KEYS) expect(store.has(key), key).toBe(false)
    expect(store.get('nandha-library-owner')).toBe('guest')
  })

  it('guest data is not wiped by a no-session restore and still merges at sign-in', async () => {
    const store = stubStorage()
    seedLibrary(store, 'guest')

    clearSyncUser()
    expect(JSON.parse(store.get('nandha-liked'))).toEqual(['song-one'])

    emptyRemote()
    const summary = await syncAllOnSignIn(USER_B)
    expect(summary.ok).toBe(true)
    expect(JSON.parse(store.get('nandha-liked'))).toEqual(['song-one'])
    expect(store.get('nandha-library-owner')).toBe(USER_B.id)
  })

  it('the same account signing back in keeps its local library', async () => {
    const store = stubStorage()
    seedLibrary(store, USER_A.id)
    emptyRemote()

    const summary = await syncAllOnSignIn(USER_A)

    expect(summary.ok).toBe(true)
    expect(JSON.parse(store.get('nandha-liked'))).toEqual(['song-one'])
    expect(JSON.parse(store.get('nandha-recent-searches'))).toEqual(['murugan'])
  })

  it('AuthProvider clears the library on sign-out, expiry and blocked refusal', () => {
    const provider = readFileSync('src/lib/AuthProvider.jsx', 'utf8')
    expect(provider).toContain("from './userLibrary.js'")
    // Null session apply, blocked refusal and explicit sign-out.
    expect(provider.match(/clearSyncUser\(\)/g)?.length).toBeGreaterThanOrEqual(3)
  })
})

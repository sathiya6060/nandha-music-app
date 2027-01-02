import { supabase, isSupabaseConfigured } from './supabase.js'
import { resolveTrackDbIds } from './supabaseCatalog.js'
import { clearLocalLibrary, libraryBelongsToAccount, prepareLibraryForUser } from './libraryOwner.js'

// Supabase sync for the user's library (item 8, 27 Nov 2026):
// likes, artist follows and user playlists sync to Supabase for
// signed-in users so they follow across devices. Guests stay
// local-only — localStorage is always the source of truth for the
// UI, and the remote is best-effort: any failure leaves the local
// data untouched (no data loss) and the app keeps working.
//
// Rules:
// - Sync runs ONLY for a real Supabase session with a uuid user id.
//   Guests never touch the remote.
// - If a table is missing (PGRST205 / 42P01 — migration 003 not
//   applied yet), remote sync switches off for the session and the
//   app stays local-only. Nothing is faked.
// - Write-through: toggleLiked / toggleFollow / playlist mutations
//   call syncLike / syncFollow / syncPlaylists (fire-and-forget).
// - Sign-in merge (syncAllOnSignIn): pull the remote library, union
//   it with the local one (local wins on a playlist conflict), then
//   push the local-only items. The module remembers the signed-in
//   user id (set by the merge, cleared on sign-out) so the
//   write-through calls need no user argument at the call site.
//
// Key names are duplicated here on purpose: this module must not
// import page components (Library.jsx / TrackRow.jsx own the keys;
// see the comments below). If a key ever changes, change it here too.
const LIKED_KEY = 'nandha-liked' // owned by src/components/TrackRow.jsx
const FOLLOWED_KEY = 'nandha-followed-artists' // owned by src/pages/Library.jsx
const USER_PLAYLISTS_KEY = 'nandha-user-playlists' // owned by src/pages/Library.jsx
const PLAYLIST_REMOTE_IDS_KEY = 'nandha-playlist-remote-ids' // local id -> remote uuid
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v)
// Max ids per `.in()` request (keeps the URL under proxy limits).
const ID_LOOKUP_CHUNK = 100
// PostgREST returns at most this many rows per request (max-rows).
const REMOTE_ROW_CAP = 1000

let currentUserId = null
let remoteOff = false // set when a table is missing; stays off for the session
// M13: the sign-in merge runs a long await chain — without an abort
// signal a sign-out mid-merge let it keep writing the OLD user's
// library into localStorage (cross-account contamination). The merge
// owns one AbortController; clearSyncUser() aborts it, and every
// local write re-checks that the merge's user is still current.
let mergeController = null

/** True when the remote is usable for this user right now. */
function isRemoteSyncOn(user) {
  const id = user?.id || currentUserId
  return (
    isSupabaseConfigured &&
    Boolean(supabase) &&
    isUuid(id) &&
    !remoteOff
  )
}

/** Abort the in-flight sign-in merge, if any. */
function abortMerge() {
  if (mergeController) {
    mergeController.abort()
    mergeController = null
  }
}

/** Throw when the merge was aborted or the user changed mid-merge. */
function throwIfMergeStale(signal, userId) {
  if (signal?.aborted || currentUserId !== userId) {
    throw new Error('merge-stale')
  }
}

function tableMissing(error) {
  const code = error?.code || ''
  const message = String(error?.message || '')
  return code === 'PGRST205' || code === '42P01' || /relation .* does not exist/i.test(message)
}

function readJsonSet(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]')
    return new Set(Array.isArray(parsed) ? parsed : [])
  } catch {
    return new Set()
  }
}

function readJsonList(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* ignore */ }
}

function readPlaylistRemoteIds() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PLAYLIST_REMOTE_IDS_KEY) || '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

/**
 * Reverse of resolveTrackDbIds: DB uuids -> UI slugs. The UI keys
 * likes and playlist tracks by slug (see supabaseCatalog.js — the
 * track `id` is its slug, the uuid lives in `dbId`), so a pull from
 * the remote must translate uuids back to slugs or the merged likes
 * would never match a track on this device. Unknown uuids pass
 * through unchanged (harmless — they match nothing locally).
 */
async function resolveTrackSlugs(uuids) {
  const out = new Map()
  const list = [...new Set((uuids || []).filter(Boolean))]
  if (list.length === 0 || !supabase) return out
  // Chunked: a long `.in()` list overflows the request URL, which used
  // to leave every liked track as a raw uuid that matches nothing.
  for (let i = 0; i < list.length; i += ID_LOOKUP_CHUNK) {
    try {
      const { data, error } = await supabase
        .from('tracks')
        .select('id, slug')
        .in('id', list.slice(i, i + ID_LOOKUP_CHUNK))
      if (!error && Array.isArray(data)) {
        for (const row of data) out.set(row.id, row.slug || row.id)
      }
    } catch {
      // offline — callers fall back to the uuids themselves
    }
  }
  return out
}

// Like tombstones (13 Dec 2026): same bug class as follows/playlists/
// recents. An unlike whose remote delete did not land (offline, flaky
// network, or the track id could not be resolved yet) was resurrected by
// the next sign-in merge, which unions remote + local likes. Every
// signed-in unlike is recorded per user (by slug) until the remote
// delete is confirmed; the merge never re-adds a tombstoned like and
// retries its delete instead.
const LIKE_TOMBSTONES_KEY = 'nandha-like-tombstones' // { [userId]: slug[] }
const unlikedThisSession = new Set() // `${userId}:${slug}`
const sessionLikeKey = (userId, slug) => `${userId}:${slug}`

function readLikeTombstoneMap() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LIKE_TOMBSTONES_KEY) || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function readLikeTombstones(userId) {
  const list = readLikeTombstoneMap()[userId]
  return new Set(Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [])
}

function setLikeTombstone(userId, slug, on) {
  if (!isUuid(userId) || typeof slug !== 'string' || !slug) return
  const all = readLikeTombstoneMap()
  const set = readLikeTombstones(userId)
  if (on === set.has(slug)) return
  if (on) set.add(slug)
  else set.delete(slug)
  if (set.size > 0) all[userId] = [...set]
  else delete all[userId]
  try {
    if (Object.keys(all).length > 0) localStorage.setItem(LIKE_TOMBSTONES_KEY, JSON.stringify(all))
    else localStorage.removeItem(LIKE_TOMBSTONES_KEY)
  } catch { /* ignore */ }
}

/** Write one like through to liked_tracks (fire-and-forget). */
export async function syncLike(trackId, liked) {
  if (!isRemoteSyncOn() || !supabase) return { ok: false, reason: 'local-only' }
  const userId = currentUserId
  // Record the intent synchronously, before any await, so a merge that
  // is already running sees it (and so an unresolved id still counts).
  if (liked) {
    unlikedThisSession.delete(sessionLikeKey(userId, trackId))
    setLikeTombstone(userId, trackId, false)
  } else {
    unlikedThisSession.add(sessionLikeKey(userId, trackId))
    setLikeTombstone(userId, trackId, true)
  }
  try {
    const resolved = await resolveTrackDbIds([trackId])
    const uuid = resolved.get(trackId)
    if (!uuid) return { ok: false, reason: 'unresolved' }
    if (liked) {
      const { error } = await supabase
        .from('liked_tracks')
        .upsert({ user_id: userId, track_id: uuid }, { onConflict: 'user_id,track_id' })
      if (error) {
        if (tableMissing(error)) remoteOff = true
        return { ok: false, reason: 'failed' }
      }
    } else {
      const { error } = await supabase
        .from('liked_tracks')
        .delete()
        .eq('user_id', userId)
        .eq('track_id', uuid)
      if (error) {
        if (tableMissing(error)) remoteOff = true
        return { ok: false, reason: 'failed' }
      }
      // Confirmed: the unlike can no longer be resurrected.
      setLikeTombstone(userId, trackId, false)
    }
    return { ok: true }
  } catch {
    return { ok: false, reason: 'failed' }
  }
}

// Follow-sync fixes (10 Dec 2026):
// 1. Unfollow tombstones. An unfollow whose remote delete did not land
//    (offline, flaky network, or the sign-in merge's SELECT already
//    returned the row) was resurrected by the next sign-in merge —
//    the same bug class as playlists (P1-9) and recents (P2-3). Every
//    signed-in unfollow is recorded per user until the remote delete
//    is confirmed; the merge never re-adds a tombstoned artist and
//    retries its delete instead. Keyed by user id so one account's
//    unfollows can never touch another account's follows.
// 2. Per-artist ordering. Follow -> unfollow tapped quickly fired an
//    upsert and a delete in parallel; if the delete reached the server
//    first the remote ended up "following" while the UI said not.
//    Calls for one artist now run strictly in order.
const FOLLOW_TOMBSTONES_KEY = 'nandha-follow-tombstones' // { [userId]: artistUuid[] }
const followChains = new Map() // artistId -> tail promise of its sync calls
// Unfollows made in this JS session, as `${userId}:${artistId}`
// (in-memory; the last action per artist wins). Covers the window
// where the remote delete already landed (tombstone cleared) but a
// running merge's SELECT had already read the row.
const unfollowedThisSession = new Set()
const sessionFollowKey = (userId, artistId) => `${userId}:${artistId}`

function readFollowTombstoneMap() {
  try {
    const parsed = JSON.parse(localStorage.getItem(FOLLOW_TOMBSTONES_KEY) || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function readFollowTombstones(userId) {
  const list = readFollowTombstoneMap()[userId]
  return new Set(Array.isArray(list) ? list : [])
}

function writeFollowTombstones(userId, set) {
  const all = readFollowTombstoneMap()
  if (set.size > 0) all[userId] = [...set]
  else delete all[userId]
  try {
    if (Object.keys(all).length > 0) localStorage.setItem(FOLLOW_TOMBSTONES_KEY, JSON.stringify(all))
    else localStorage.removeItem(FOLLOW_TOMBSTONES_KEY)
  } catch { /* ignore */ }
}

function setFollowTombstone(userId, artistId, on) {
  if (!isUuid(userId) || !isUuid(artistId)) return
  const set = readFollowTombstones(userId)
  if (on === set.has(artistId)) return
  if (on) set.add(artistId)
  else set.delete(artistId)
  writeFollowTombstones(userId, set)
}

async function runSyncFollow(artistId, following, userId) {
  if (!isRemoteSyncOn() || !supabase || currentUserId !== userId) {
    return { ok: false, reason: 'local-only' }
  }
  try {
    if (following) {
      const { error } = await supabase
        .from('followed_artists')
        .upsert({ user_id: userId, artist_id: artistId }, { onConflict: 'user_id,artist_id' })
      if (error) {
        if (tableMissing(error)) remoteOff = true
        return { ok: false, reason: 'failed' }
      }
    } else {
      const { error } = await supabase
        .from('followed_artists')
        .delete()
        .eq('user_id', userId)
        .eq('artist_id', artistId)
      if (error) {
        if (tableMissing(error)) remoteOff = true
        return { ok: false, reason: 'failed' }
      }
      // Confirmed: the unfollow can no longer be resurrected.
      setFollowTombstone(userId, artistId, false)
    }
    return { ok: true }
  } catch {
    return { ok: false, reason: 'failed' }
  }
}

/** Write one follow through to followed_artists (fire-and-forget). */
export function syncFollow(artistId, following) {
  if (!isRemoteSyncOn() || !supabase) return Promise.resolve({ ok: false, reason: 'local-only' })
  // Artist ids are DB uuids (mapArtist). A non-uuid id cannot be
  // written to the uuid FK column — it stays local.
  if (!isUuid(artistId)) return Promise.resolve({ ok: false, reason: 'local-only' })
  const userId = currentUserId
  // Record the intent synchronously, before any await, so a merge
  // that is already running sees it.
  if (following) {
    unfollowedThisSession.delete(sessionFollowKey(userId, artistId))
    setFollowTombstone(userId, artistId, false)
  } else {
    unfollowedThisSession.add(sessionFollowKey(userId, artistId))
    setFollowTombstone(userId, artistId, true)
  }
  const prev = followChains.get(artistId) || Promise.resolve()
  const run = prev
    .catch(() => {})
    .then(() => runSyncFollow(artistId, following, userId))
  followChains.set(artistId, run)
  run.then(
    () => { if (followChains.get(artistId) === run) followChains.delete(artistId) },
    () => { if (followChains.get(artistId) === run) followChains.delete(artistId) },
  )
  return run
}

async function pushOnePlaylist(playlist, mapping) {
  const local = readJsonList(USER_PLAYLISTS_KEY)
  const mine = local.find((p) => String(p.id) === String(playlist.id))
  if (!mine) return true
  const resolved = await resolveTrackDbIds(mine.trackIds || [])
  const trackUuids = (mine.trackIds || [])
    .map((id) => resolved.get(id))
    .filter(Boolean)
  let remoteId = mapping[String(mine.id)]
  if (!remoteId) {
    const { data, error } = await supabase
      .from('playlists')
      .insert({ title_en: mine.title || 'Playlist', owner_id: currentUserId, is_curated: false })
      .select('id')
      .single()
    if (error || !data?.id) {
      if (tableMissing(error)) remoteOff = true
      return false
    }
    remoteId = data.id
    mapping[String(mine.id)] = remoteId
    writeJson(PLAYLIST_REMOTE_IDS_KEY, mapping)
  } else {
    const { error } = await supabase
      .from('playlists')
      .update({ title_en: mine.title || 'Playlist' })
      .eq('id', remoteId)
    if (error) {
      if (tableMissing(error)) remoteOff = true
      return false
    }
    const { error: deleteError } = await supabase.from('playlist_tracks').delete().eq('playlist_id', remoteId)
    // A failed delete must abort this playlist's push: the insert
    // below would conflict with the tracks that are still there.
    if (deleteError) {
      if (tableMissing(deleteError)) remoteOff = true
      return false
    }
  }
  if (trackUuids.length > 0) {
    const { error } = await supabase.from('playlist_tracks').insert(
      trackUuids.map((trackId, i) => ({ playlist_id: remoteId, track_id: trackId, position: i })),
    )
    if (error) {
      if (tableMissing(error)) remoteOff = true
      return false
    }
  }
  return true
}

/**
 * FIX P1-9: deleting a playlist was local-only — the next sign-in
 * merge pulled it back from the server ("resurrects cross-device").
 * Delete the remote row (playlist_tracks cascade) and forget the
 * local->remote id mapping.
 */
export async function deleteRemotePlaylist(localId) {
  const mapping = readPlaylistRemoteIds()
  const remoteId = mapping[String(localId)]
  if (remoteId) {
    delete mapping[String(localId)]
    writeJson(PLAYLIST_REMOTE_IDS_KEY, mapping)
  }
  if (!remoteId || !isRemoteSyncOn() || !supabase) {
    return { ok: !remoteId, reason: remoteId ? 'local-only' : undefined }
  }
  try {
    const { error } = await supabase
      .from('playlists')
      .delete()
      .eq('id', remoteId)
      .eq('is_curated', false)
    if (error) {
      if (tableMissing(error)) remoteOff = true
      // Keep the mapping so a later retry can still delete it.
      mapping[String(localId)] = remoteId
      writeJson(PLAYLIST_REMOTE_IDS_KEY, mapping)
      return { ok: false, reason: 'failed' }
    }
    return { ok: true }
  } catch {
    mapping[String(localId)] = remoteId
    writeJson(PLAYLIST_REMOTE_IDS_KEY, mapping)
    return { ok: false, reason: 'failed' }
  }
}

// Review #13: syncs run one at a time. Two overlapping runs both saw
// no remote mapping and INSERTed duplicate remote playlists, and their
// delete-then-insert of playlist_tracks interleaved. A call made while
// a run is in flight marks it dirty; the in-flight run then runs ONCE
// more (a burst of mutations collapses into one trailing sync), and
// every caller gets the promise of that final result.
let playlistSyncRun = null
let playlistSyncDirty = false

/** Push all local user playlists to the remote (fire-and-forget). */
export function syncPlaylists() {
  if (playlistSyncRun) {
    playlistSyncDirty = true
    return playlistSyncRun
  }
  playlistSyncRun = (async () => {
    let result
    try {
      do {
        playlistSyncDirty = false
        result = await runSyncPlaylists()
      } while (playlistSyncDirty)
    } finally {
      playlistSyncRun = null
    }
    return result
  })()
  return playlistSyncRun
}

async function runSyncPlaylists() {
  if (!isRemoteSyncOn() || !supabase) return { ok: false, reason: 'local-only' }
  try {
    const mapping = readPlaylistRemoteIds()
    const local = readJsonList(USER_PLAYLISTS_KEY)
    // FIX P1-10: a failed playlist push used to return silently and
    // the sync still reported ok:true (false success). Count failures.
    let failed = 0
    for (const playlist of local) {
      if (remoteOff) break
      try {
        if (!(await pushOnePlaylist(playlist, mapping))) failed += 1
      } catch {
        failed += 1
      }
    }
    if (remoteOff) return { ok: false, reason: 'tables-missing' }
    return failed > 0 ? { ok: false, reason: 'partial', failed } : { ok: true }
  } catch {
    return { ok: false, reason: 'failed' }
  }
}

/**
 * Sign-in merge: pull the remote library, union it with the local
 * one, then push the local-only items. Called once per sign-in (see
 * AppShell). Returns a summary; on any remote failure the local
 * data is left exactly as it was.
 */
export async function syncAllOnSignIn(user) {
  prepareLibraryForUser(user?.id, currentUserId) // sign-out leak fix
  if (!isRemoteSyncOn(user) || !supabase) {
    currentUserId = null; unlikedThisSession.clear()
    return { ok: false, reason: 'local-only' }
  }
  // A second sign-in cancels the first merge before starting its own.
  abortMerge()
  currentUserId = user.id
  const signal = new AbortController()
  mergeController = signal
  const summary = { likes: 0, follows: 0, playlists: 0 }
  try {
    // Likes: union remote + local, then push the local-only ones.
    // Remote ids are uuids; local ids are slugs — translate first.
    const { data: remoteLikes, error: likesError } = await supabase
      .from('liked_tracks')
      .select('track_id')
      .eq('user_id', user.id)
    throwIfMergeStale(signal.signal, user.id)
    if (likesError) {
      if (tableMissing(likesError)) remoteOff = true
      return { ok: false, reason: 'failed' }
    }
    const localLikes = readJsonSet(LIKED_KEY)
    const remoteLikeUuids = new Set((remoteLikes || []).map((r) => r.track_id))
    const slugByUuid = await resolveTrackSlugs([...remoteLikeUuids])
    const remoteLikeSlugs = new Set(
      [...remoteLikeUuids].map((u) => slugByUuid.get(u) || u),
    )
    const likeTombstones = readLikeTombstones(user.id)
    const isUnliked = (slug) =>
      likeTombstones.has(slug) || unlikedThisSession.has(sessionLikeKey(user.id, slug))
    // Unliked tracks (tombstoned) are NOT pulled back in.
    const remoteLikesKept = [...remoteLikeSlugs].filter((slug) => !isUnliked(slug))
    const mergedLikes = new Set([...localLikes, ...remoteLikesKept])
    if (mergedLikes.size !== localLikes.size) {
      // M13: re-check the user immediately before every local write.
      throwIfMergeStale(signal.signal, user.id)
      writeJson(LIKED_KEY, [...mergedLikes])
      window.dispatchEvent(new CustomEvent('nandha-liked-changed'))
    }
    summary.likes = mergedLikes.size
    // Retry the remote delete of every tombstoned like the server still
    // lists; a like made again locally since makes the tombstone obsolete.
    // N+1 batch fix (16 Dec 2026): one chunked `.in()` delete for all
    // tombstoned likes (uuids already known from the pull — no per-slug
    // resolve + delete). Tombstones clear only on a confirmed delete.
    const uuidBySlug = new Map(
      [...remoteLikeUuids].map((u) => [slugByUuid.get(u) || u, u]),
    )
    const tombstoned = [...remoteLikeSlugs].filter((slug) => isUnliked(slug))
    const localNow = readJsonSet(LIKED_KEY)
    const deleteUuids = []
    const deleteSlugs = []
    for (const slug of tombstoned) {
      if (localNow.has(slug)) setLikeTombstone(user.id, slug, false)
      else if (uuidBySlug.get(slug)) {
        deleteUuids.push(uuidBySlug.get(slug))
        deleteSlugs.push(slug)
      }
    }
    for (let i = 0; i < deleteUuids.length; i += ID_LOOKUP_CHUNK) {
      throwIfMergeStale(signal.signal, user.id)
      const chunk = deleteUuids.slice(i, i + ID_LOOKUP_CHUNK)
      const { error } = await supabase
        .from('liked_tracks')
        .delete()
        .eq('user_id', user.id)
        .in('track_id', chunk)
      if (error) {
        if (tableMissing(error)) remoteOff = true
      } else {
        for (const slug of deleteSlugs.slice(i, i + ID_LOOKUP_CHUNK)) {
          setLikeTombstone(user.id, slug, false)
        }
      }
    }
    // A tombstone the server no longer lists is moot (the delete landed
    // some other way). Only trust that when the listing was not capped.
    if ((remoteLikes || []).length < REMOTE_ROW_CAP) {
      for (const slug of likeTombstones) {
        if (!remoteLikeSlugs.has(slug)) setLikeTombstone(user.id, slug, false)
      }
    }
    const localResolved = await resolveTrackDbIds([...localLikes])
    // N+1 batch fix: one chunked upsert for every local-only like
    // instead of one resolve + upsert per track.
    throwIfMergeStale(signal.signal, user.id)
    const stillLiked = readJsonSet(LIKED_KEY)
    const pushLikes = []
    for (const [slug, uuid] of localResolved) {
      if (!stillLiked.has(slug)) continue
      if (uuid && !remoteLikeUuids.has(uuid)) {
        unlikedThisSession.delete(sessionLikeKey(user.id, slug))
        setLikeTombstone(user.id, slug, false)
        pushLikes.push({ user_id: user.id, track_id: uuid })
      }
    }
    for (let i = 0; i < pushLikes.length; i += ID_LOOKUP_CHUNK) {
      throwIfMergeStale(signal.signal, user.id)
      const { error } = await supabase
        .from('liked_tracks')
        .upsert(pushLikes.slice(i, i + ID_LOOKUP_CHUNK), { onConflict: 'user_id,track_id' })
      if (error && tableMissing(error)) remoteOff = true
    }

    // Follows: same union, uuid ids only on the remote side.
    // Tombstoned / unfollowed-this-session artists are never re-added
    // (an unfollow can no longer be resurrected by this merge).
    const { data: remoteFollows, error: followsError } = await supabase
      .from('followed_artists')
      .select('artist_id')
      .eq('user_id', user.id)
    throwIfMergeStale(signal.signal, user.id)
    if (followsError) {
      if (tableMissing(followsError)) remoteOff = true
      return { ok: false, reason: 'failed' }
    }
    const localFollows = readJsonSet(FOLLOWED_KEY)
    const tombstones = readFollowTombstones(user.id)
    const isUnfollowed = (id) =>
      tombstones.has(id) || unfollowedThisSession.has(sessionFollowKey(user.id, id))
    const remoteFollowIds = new Set((remoteFollows || []).map((r) => r.artist_id))
    // FIX: unfollowed artists (tombstoned) are NOT pulled back in.
    const remoteKept = [...remoteFollowIds].filter((id) => !isUnfollowed(id))
    const mergedFollows = new Set([...localFollows, ...remoteKept])
    if (mergedFollows.size !== localFollows.size) {
      throwIfMergeStale(signal.signal, user.id)
      writeJson(FOLLOWED_KEY, [...mergedFollows])
      window.dispatchEvent(new CustomEvent('nandha-followed-changed'))
    }
    summary.follows = mergedFollows.size
    // N+1 batch fix (16 Dec 2026): one chunked delete + one chunked
    // upsert instead of one request per artist. Per-artist ordering
    // is preserved by registering the batch on each artist's
    // followChain: a toggle tapped during the merge queues after it,
    // and the batch waits for toggles already in flight.
    throwIfMergeStale(signal.signal, user.id)
    const followedNow = readJsonSet(FOLLOWED_KEY)
    const deleteFollows = []
    for (const id of remoteFollowIds) {
      if (!isUnfollowed(id)) continue
      if (!followedNow.has(id)) deleteFollows.push(id)
      // Followed again locally since: the tombstone is obsolete.
      else setFollowTombstone(user.id, id, false)
    }
    const pushFollows = [...localFollows].filter(
      (id) => followedNow.has(id) && isUuid(id) && !remoteFollowIds.has(id),
    )
    const batchIds = [...deleteFollows, ...pushFollows]
    if (batchIds.length > 0) {
      const prior = batchIds.map((id) => followChains.get(id)).filter(Boolean)
      const batch = (async () => {
        await Promise.allSettled(prior)
        if (currentUserId !== user.id) return
        for (let i = 0; i < deleteFollows.length; i += ID_LOOKUP_CHUNK) {
          const chunk = deleteFollows.slice(i, i + ID_LOOKUP_CHUNK)
          const { error } = await supabase
            .from('followed_artists')
            .delete()
            .eq('user_id', user.id)
            .in('artist_id', chunk)
          if (error) {
            if (tableMissing(error)) remoteOff = true
          } else {
            for (const id of chunk) setFollowTombstone(user.id, id, false)
          }
        }
        for (let i = 0; i < pushFollows.length; i += ID_LOOKUP_CHUNK) {
          const rows = pushFollows
            .slice(i, i + ID_LOOKUP_CHUNK)
            .map((artistId) => ({ user_id: user.id, artist_id: artistId }))
          const { error } = await supabase
            .from('followed_artists')
            .upsert(rows, { onConflict: 'user_id,artist_id' })
          if (error && tableMissing(error)) remoteOff = true
        }
      })()
      for (const id of batchIds) {
        followChains.set(id, batch)
        batch.then(
          () => { if (followChains.get(id) === batch) followChains.delete(id) },
          () => { if (followChains.get(id) === batch) followChains.delete(id) },
        )
      }
      await batch
      throwIfMergeStale(signal.signal, user.id)
    }

    // Playlists: pull remote ones the device has never seen, then
    // push the local ones (local wins on a title/tracks conflict).
    const { data: remotePlaylists, error: playlistsError } = await supabase
      .from('playlists')
      .select('id, title_en, title_ta')
      .eq('is_curated', false)
    throwIfMergeStale(signal.signal, user.id)
    if (playlistsError) {
      if (tableMissing(playlistsError)) remoteOff = true
      return { ok: false, reason: 'failed' }
    }
    const mapping = readPlaylistRemoteIds()
    const mappedRemoteIds = new Set(Object.values(mapping))
    const local = readJsonList(USER_PLAYLISTS_KEY)
    let changed = false
    // N+1 batch fix (16 Dec 2026): one `.in()` read for every unmapped
    // playlist's tracks + one slug resolve, instead of two requests
    // per playlist. A failed read must NOT create empty local copies:
    // the trailing syncPlaylists() would then delete the remote
    // tracks and insert nothing, wiping the playlists on both sides.
    // On error every unmapped playlist is skipped, both sides intact.
    const unmapped = (remotePlaylists || []).filter((r) => !mappedRemoteIds.has(r.id))
    if (unmapped.length > 0) {
      const tracksByPlaylist = new Map()
      let pullFailed = false
      for (let i = 0; i < unmapped.length && !pullFailed; i += ID_LOOKUP_CHUNK) {
        const chunk = unmapped.slice(i, i + ID_LOOKUP_CHUNK)
        const { data: rows, error: rowsError } = await supabase
          .from('playlist_tracks')
          .select('playlist_id, track_id, position')
          .in('playlist_id', chunk.map((r) => r.id))
          .order('position')
        throwIfMergeStale(signal.signal, user.id)
        if (rowsError) {
          if (tableMissing(rowsError)) remoteOff = true
          pullFailed = true
          break
        }
        // PostgREST caps a response at REMOTE_ROW_CAP rows: a capped
        // batch could silently truncate a playlist, and the trailing
        // sync would wipe the missing remote tracks. Fall back to
        // one read per playlist for a capped chunk (old behaviour).
        if ((rows || []).length >= REMOTE_ROW_CAP) {
          for (const remote of chunk) {
            const { data: one, error: oneError } = await supabase
              .from('playlist_tracks')
              .select('track_id, position')
              .eq('playlist_id', remote.id)
              .order('position')
            throwIfMergeStale(signal.signal, user.id)
            if (oneError) {
              if (tableMissing(oneError)) remoteOff = true
              pullFailed = true
              break
            }
            tracksByPlaylist.set(remote.id, (one || []).map((r) => r.track_id))
          }
        } else {
          for (const remote of chunk) tracksByPlaylist.set(remote.id, [])
          for (const row of rows || []) tracksByPlaylist.get(row.playlist_id)?.push(row.track_id)
        }
      }
      if (!pullFailed) {
        // Remote track ids are uuids; local playlists store slugs.
        const allUuids = unmapped.flatMap((r) => tracksByPlaylist.get(r.id) || [])
        const trackSlugByUuid = await resolveTrackSlugs(allUuids)
        throwIfMergeStale(signal.signal, user.id)
        for (const remote of unmapped) {
          const localId = `remote-${remote.id}`
          local.push({
            id: localId,
            title: remote.title_en || remote.title_ta || 'Playlist',
            description: '',
            cover: null,
            trackIds: (tracksByPlaylist.get(remote.id) || []).map(
              (u) => trackSlugByUuid.get(u) || u,
            ),
            isUser: true,
            createdAt: new Date().toISOString(),
          })
          mapping[localId] = remote.id
          changed = true
        }
      }
    }
    if (changed) {
      throwIfMergeStale(signal.signal, user.id)
      writeJson(USER_PLAYLISTS_KEY, local)
      writeJson(PLAYLIST_REMOTE_IDS_KEY, mapping)
      window.dispatchEvent(new CustomEvent('nandha-playlists-changed'))
    }
    summary.playlists = local.length
    throwIfMergeStale(signal.signal, user.id)
    await syncPlaylists()

    return { ok: true, ...summary }
  } catch (err) {
    // M13: aborted / superseded merges are not failures — they wrote
    // nothing after the user changed, which is the correct outcome.
    if (err?.message === 'merge-stale') return { ok: false, reason: 'aborted' }
    return { ok: false, reason: 'failed' }
  } finally {
    if (mergeController === signal) mergeController = null
  }
}

/** Sign-out: forget the sync user; clear its local library too. */
export function clearSyncUser() {
  // M13: cancel any in-flight merge — its later writes must never
  // land after sign-out (cross-account contamination).
  abortMerge()
  const hadAccount = libraryBelongsToAccount(currentUserId)
  currentUserId = null; unlikedThisSession.clear()
  if (hadAccount) clearLocalLibrary()
}

/**
 * Orphan cleanup (#8/H11): drop liked ids that have no track in the
 * loaded catalog (deleted/renamed tracks). Callers must only call
 * this once the catalog has actually loaded — while it is still
 * loading, a Supabase-only id looks orphan and would be deleted.
 * Returns the removed ids (empty when nothing was pruned).
 */
export function pruneLikedIds(catalogIds) {
  const liked = readJsonSet(LIKED_KEY)
  const known = new Set((catalogIds || []).map((id) => String(id)))
  const removed = [...liked].filter((id) => !known.has(String(id)))
  if (removed.length === 0) return removed
  for (const id of removed) liked.delete(id)
  writeJson(LIKED_KEY, [...liked])
  window.dispatchEvent(new CustomEvent('nandha-liked-changed', { detail: { pruned: removed } }))
  return removed
}

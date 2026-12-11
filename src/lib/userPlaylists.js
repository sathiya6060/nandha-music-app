// User-playlist CRUD (backlog item #3, 29 Nov 2026).
//
// The single owner of the user-playlists localStorage list. Before
// this, getUserPlaylists/save lived in Library.jsx and Playlists.jsx
// + PlaylistDetail.jsx each wrote the key by hand — create-only,
// no add/remove/rename/delete anywhere in the app. Every mutation
// here:
// - writes localStorage first (always the source of truth for the
//   UI — guests are local-only, exactly like likes/follows),
// - dispatches 'nandha-playlists-changed' so Library / Playlists /
//   PlaylistDetail re-read,
// - fires the signed-in write-through syncPlaylists() (fire-and-
//   forget, best-effort — a sync failure never touches local data;
//   see userLibrary.js for the sync rules).
//
// Return values are plain status strings so callers can toast the
// exact outcome ('added' / 'already' / 'missing' / …) instead of
// guessing from state. Nothing here throws on bad input —
// corrupt storage reads as [] and invalid ids report 'missing'.
import { syncPlaylists, deleteRemotePlaylist } from './userLibrary.js'

export const USER_PLAYLISTS_KEY = 'nandha-user-playlists'

export const MAX_PLAYLIST_TITLE_LENGTH = 80

function readList() {
  try {
    const parsed = JSON.parse(localStorage.getItem(USER_PLAYLISTS_KEY) || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function getUserPlaylists() {
  return readList()
}

/** Persist + notify. Callers that mutate via the helpers below get this free. */
export function saveUserPlaylists(list) {
  try {
    localStorage.setItem(USER_PLAYLISTS_KEY, JSON.stringify(list))
  } catch {
    // storage unavailable (private mode) — the in-memory UI state
    // still updates via the caller's setState; the change just
    // does not survive a reload.
  }
  window.dispatchEvent(new CustomEvent('nandha-playlists-changed'))
}

function syncBestEffort() {
  syncPlaylists().catch(() => {})
}

function titleError(title) {
  const trimmed = String(title || '').trim()
  if (!trimmed) return 'nameRequired'
  if (trimmed.length > MAX_PLAYLIST_TITLE_LENGTH) return 'nameTooLong'
  return null
}

function newPlaylist(title, trackIds = []) {
  // Date.now() alone collides when two playlists are created in the
  // same millisecond (the delete test caught this) — add a random
  // suffix so every local id is unique.
  return {
    id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title,
    description: '',
    cover: null,
    trackIds,
    isUser: true,
    createdAt: new Date().toISOString(),
  }
}

/** Create an empty user playlist. Returns { playlist } or { error }. */
export function createPlaylist(title) {
  const error = titleError(title)
  if (error) return { error }
  const playlist = newPlaylist(String(title).trim())
  saveUserPlaylists([...readList(), playlist])
  syncBestEffort()
  return { playlist }
}

/** Create a user playlist with one track already in it. */
export function createPlaylistWithTrack(title, trackId) {
  const error = titleError(title)
  if (error) return { error }
  const playlist = newPlaylist(String(title).trim(), trackId ? [String(trackId)] : [])
  saveUserPlaylists([...readList(), playlist])
  syncBestEffort()
  return { playlist }
}

/**
 * Add a track to an existing user playlist.
 * 'added' | 'already' (no duplicate written) | 'missing' (no such playlist).
 */
export function addTrackToPlaylist(playlistId, trackId) {
  const list = readList()
  const playlist = list.find((p) => String(p.id) === String(playlistId))
  if (!playlist) return 'missing'
  const id = String(trackId)
  if ((playlist.trackIds || []).includes(id)) return 'already'
  saveUserPlaylists(
    list.map((p) =>
      String(p.id) === String(playlistId)
        ? { ...p, trackIds: [...(p.trackIds || []), id] }
        : p,
    ),
  )
  syncBestEffort()
  return 'added'
}

/** Remove a track from a user playlist. 'removed' | 'missing'. */
export function removeTrackFromPlaylist(playlistId, trackId) {
  const list = readList()
  const playlist = list.find((p) => String(p.id) === String(playlistId))
  if (!playlist) return 'missing'
  if (!(playlist.trackIds || []).includes(String(trackId))) return 'missing'
  saveUserPlaylists(
    list.map((p) =>
      String(p.id) === String(playlistId)
        ? { ...p, trackIds: (p.trackIds || []).filter((t) => String(t) !== String(trackId)) }
        : p,
    ),
  )
  syncBestEffort()
  return 'removed'
}

/**
 * Rename a user playlist. 'renamed' | 'nameRequired' | 'nameTooLong' | 'missing'.
 */
export function renamePlaylist(playlistId, title) {
  const error = titleError(title)
  if (error) return error
  const list = readList()
  if (!list.some((p) => String(p.id) === String(playlistId))) return 'missing'
  saveUserPlaylists(
    list.map((p) =>
      String(p.id) === String(playlistId) ? { ...p, title: String(title).trim() } : p,
    ),
  )
  syncBestEffort()
  return 'renamed'
}

/** Delete a user playlist. 'deleted' | 'missing'. */
export function deletePlaylist(playlistId) {
  const list = readList()
  if (!list.some((p) => String(p.id) === String(playlistId))) return 'missing'
  saveUserPlaylists(list.filter((p) => String(p.id) !== String(playlistId)))
  // FIX P1-9: delete the remote copy too (was local-only -> resurrected).
  deleteRemotePlaylist(playlistId).catch(() => {})
  return 'deleted'
}

/**
 * Persist a reordered track-id list for a user playlist.
 * The order must be a permutation of the current ids — anything else
 * is 'invalid' and nothing is written (a dropped/duplicated id
 * would silently lose a track). 'reordered' | 'invalid' | 'missing'.
 */
export function reorderPlaylistTracks(playlistId, orderedIds) {
  const list = readList()
  const playlist = list.find((p) => String(p.id) === String(playlistId))
  if (!playlist) return 'missing'
  const current = (playlist.trackIds || []).map(String)
  const next = (orderedIds || []).map(String)
  const sameSet =
    next.length === current.length &&
    next.every((id) => current.includes(id)) &&
    current.every((id) => next.includes(id))
  if (!sameSet) return 'invalid'
  saveUserPlaylists(
    list.map((p) =>
      String(p.id) === String(playlistId) ? { ...p, trackIds: next } : p,
    ),
  )
  syncBestEffort()
  return 'reordered'
}

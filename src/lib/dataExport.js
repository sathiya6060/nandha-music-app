// Full data export (item 15, 29 Nov 2026) — the user's right to
// their data, in-app (Settings → "Export my data").
//
// Builds one JSON file with everything the app holds about the
// signed-in user, then downloads it. All server reads go through the
// normal Supabase client as the signed-in user, so RLS decides what
// is returned — the export can only ever contain the caller's OWN
// rows (liked_tracks / followed_artists / playlists /
// playlist_tracks / recent_searches all have owner-only select
// policies). Guests get
// the same file with account/library empty and their device-local
// data included.
//
// Play history is the honest exception: play_events is admin-read
// only (migration 001 — plays are counted as anonymous per-song
// totals, never as a per-user history), so a signed-in user cannot
// read their own play rows through the client, and the app keeps no
// per-user play history on the device either. The export says so
// explicitly instead of silently omitting the section or inventing
// an empty history.
//
// Every section is best-effort: a failed query records its error in
// that section and the export still completes — a missing table or
// a dropped network must never turn "download my data" into a dead
// button. This module never throws.
import { supabase } from './supabase.js'
import { readLocalExportData } from './localData.js'

export const DATA_EXPORT_VERSION = 1

export const PLAY_HISTORY_NOTE =
  'Per-user play history is not stored: plays are counted as anonymous totals per song (no account attached), and the app keeps no play history on this device.'

function toError(value) {
  if (!value) return 'unknown error'
  if (typeof value === 'string') return value
  return value.message || String(value)
}

async function safeSection(run, fallback) {
  try {
    const { data, error } = await run()
    if (error) return { ...fallback, error: toError(error) }
    return data
  } catch (err) {
    return { ...fallback, error: toError(err) }
  }
}

/**
 * Build the export object. `client` is injectable for tests; the
 * default is the real Supabase client (null when unconfigured —
 * then the export is device-local data only).
 */
export async function buildDataExport(client = supabase) {
  const exportedAt = new Date().toISOString()
  const data = {
    app: 'Nandha Music',
    exportedAt,
    version: DATA_EXPORT_VERSION,
    account: null,
    library: { likedTracks: [], followedArtists: [], playlists: [], recentSearches: [] },
    local: readLocalExportData(),
    playHistory: { available: false, note: PLAY_HISTORY_NOTE },
  }

  let user = null
  if (client?.auth?.getUser) {
    try {
      const { data: userData } = await client.auth.getUser()
      user = userData?.user || null
    } catch {
      user = null
    }
  }
  if (!user || !client) return data

  data.account = {
    id: user.id,
    email: user.email || null,
    createdAt: user.created_at || null,
  }

  const userId = user.id

  data.library.likedTracks = await safeSection(
    () =>
      client
        .from('liked_tracks')
        .select('track_id, liked_at')
        .eq('user_id', userId)
        .order('liked_at', { ascending: false }),
    [],
  )
  data.library.followedArtists = await safeSection(
    () =>
      client
        .from('followed_artists')
        .select('artist_id, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
    [],
  )
  const playlists = await safeSection(
    () =>
      client
        .from('playlists')
        .select('id, title_en, title_ta, created_at, playlist_tracks(track_id, position)')
        .eq('owner_id', userId)
        .eq('is_curated', false)
        .order('created_at', { ascending: false }),
    [],
  )
  data.library.playlists = Array.isArray(playlists)
    ? playlists.map((p) => ({
        id: p.id,
        title: p.title_en || p.title_ta || 'Playlist',
        createdAt: p.created_at || null,
        tracks: (p.playlist_tracks || [])
          .slice()
          .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
          .map((t) => ({ trackId: t.track_id, position: t.position ?? 0 })),
      }))
    : playlists
  // Review #10 (10 Dec 2026): signed-in users' searches are synced to
  // recent_searches (migration 014), so they belong in the export.
  // Best-effort like every other section.
  data.library.recentSearches = await safeSection(
    () =>
      client
        .from('recent_searches')
        .select('query, searched_at')
        .eq('user_id', userId)
        .order('searched_at', { ascending: false }),
    [],
  )

  return data
}

/** Download a built export object as a JSON file. Returns true on success. */
export function downloadDataExport(data) {
  try {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'nandha-music-data.json'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return true
  } catch {
    return false
  }
}

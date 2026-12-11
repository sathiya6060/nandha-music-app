// Admin id resolution — UI ids/titles/names -> DB uuids.
// Split from supabaseAdmin.js (item #11, 29 Nov 2026):
// verbatim move, behaviour identical.

import { supabase } from '../supabase.js'
import { isUuid } from '../catalog/catalogIds.js'

export async function resolveArtistId(artistIdOrName) {
  if (!artistIdOrName) return null
  if (isUuid(artistIdOrName)) return artistIdOrName
  const { data, error } = await supabase
    .from('artists')
    .select('id')
    .eq('name', String(artistIdOrName))
    .maybeSingle()
  if (!error && data?.id) return data.id
  return null
}

/**
 * M6: exact-match a row by value across several text fields, client
 * side. PostgREST `.or(title_en.eq.X,title_ta.eq.X)` parses commas as
 * filter separators, so a title like "Love, Devotional" produced a
 * malformed filter and resolved to null (or a duplicate row). Fetching
 * the small table and matching here is comma-proof. Exported for tests.
 */
export function matchRowByFields(rows, value, fields) {
  const wanted = String(value || '').trim()
  if (!wanted) return null
  for (const row of rows || []) {
    for (const field of fields) {
      if (String(row?.[field] || '').trim() === wanted) return row
    }
  }
  return null
}

export async function resolveAlbumId(albumIdOrTitle) {
  if (!albumIdOrTitle) return null
  if (isUuid(albumIdOrTitle)) return albumIdOrTitle
  const { data, error } = await supabase
    .from('albums')
    .select('id, title_en, title_ta')
    .limit(500)
  if (error || !Array.isArray(data)) return null
  return matchRowByFields(data, albumIdOrTitle, ['title_en', 'title_ta'])?.id || null
}


// Resolve a UI album/artist/playlist to its DB uuid by title/name.
// Needed when the UI only knows a fallback string id ('annamalaiyar')
// for a row that exists in Supabase under a uuid.
export async function resolveAlbumDbId(uiAlbum) {
  if (isUuid(uiAlbum?.id)) return uiAlbum.id
  // FIX (review): a NEW album (no id) used to adopt an existing album
  // with the same title and unassign all of its tracks.
  if (!uiAlbum?.id) return null
  const title = (uiAlbum?.titleEn || uiAlbum?.titleTa || '').trim()
  if (!title) return null
  const { data, error } = await supabase
    .from('albums')
    .select('id, title_en, title_ta')
    .limit(500)
  if (error || !Array.isArray(data)) return null
  return matchRowByFields(data, title, ['title_en', 'title_ta'])?.id || null
}

export async function resolveArtistDbId(uiArtist) {
  if (isUuid(uiArtist?.id)) return uiArtist.id
  // FIX (review): a NEW artist (no id) used to overwrite an existing
  // artist's bio/socials when the name matched.
  if (!uiArtist?.id) return null
  const name = (uiArtist?.name || uiArtist?.nameTa || '').trim()
  if (!name) return null
  const { data, error } = await supabase
    .from('artists')
    .select('id, name, name_ta')
    .limit(500)
  if (error || !Array.isArray(data)) return null
  return matchRowByFields(data, name, ['name', 'name_ta'])?.id || null
}

export async function resolvePlaylistDbId(uiPlaylist) {
  if (isUuid(uiPlaylist?.id)) return uiPlaylist.id
  // FIX (review): create mode (no id) must never adopt an existing row.
  if (!uiPlaylist?.id) return null
  const title = (uiPlaylist?.titleEn || uiPlaylist?.name || '').trim()
  if (!title) return null
  // FIX (review): only ever match a CURATED playlist — a user's private
  // playlist with the same title used to be taken over by the admin.
  const { data } = await supabase
    .from('playlists')
    .select('id')
    .eq('title_en', title)
    .eq('is_curated', true)
    .limit(1)
    .maybeSingle()
  return data?.id || null
}

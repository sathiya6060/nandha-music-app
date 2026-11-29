// Admin playlist writes (curated; order via playlist_tracks.position).
// Split from supabaseAdmin.js (item #11, 29 Nov 2026):
// verbatim move, behaviour identical.

import { supabase } from '../supabase.js'
import { resolveTrackDbIds } from '../catalog/catalogIds.js'
import { slugify, singleRowOrThrow, rowsOrThrow } from './adminDb.js'
import { uploadCover } from './adminUploads.js'
import { resolvePlaylistDbId } from './adminResolve.js'
import { invalidateAfterWrite } from './adminErrors.js'
import { logAdminAction } from '../auditLog.js'

// ---------------------------------------------------------------------------
// Playlists (curated; track order via playlist_tracks.position)
// ---------------------------------------------------------------------------
export async function savePlaylistToSupabase(uiPlaylist, { coverFile = null, trackIds = [], trackIdsLoaded = true } = {}) {
  // C5: same loaded-list guard as albums — an unloaded (empty) track
  // list must never wipe the playlist's membership.
  if (!trackIdsLoaded) {
    throw new Error('Track list is not loaded yet — wait for it to load, then save again.')
  }
  const playlistId = await resolvePlaylistDbId(uiPlaylist)
  const isEdit = Boolean(playlistId)
  let coverUrl = uiPlaylist.cover || null
  if (typeof coverUrl === 'string' && (coverUrl.startsWith('data:') || coverUrl.startsWith('blob:'))) coverUrl = null
  if (coverFile) coverUrl = await uploadCover(coverFile, slugify(uiPlaylist.titleEn || uiPlaylist.name))

  const { data: { user } } = await supabase.auth.getUser()
  const row = {
    title_en: (uiPlaylist.titleEn || uiPlaylist.name || '').trim(),
    title_ta: (uiPlaylist.titleTa || '').trim() || null,
    description_en: (uiPlaylist.descriptionEn || uiPlaylist.description || '').trim() || null,
    description_ta: (uiPlaylist.descriptionTa || '').trim() || null,
    cover_url: coverUrl,
    owner_id: user?.id || null,
    is_curated: true,
  }
  let saved
  if (isEdit) {
    saved = singleRowOrThrow(
      await supabase.from('playlists').update(row).eq('id', playlistId).select('id').single(),
    )
  } else {
    saved = singleRowOrThrow(
      await supabase.from('playlists').insert(row).select('id').single(),
    )
  }

  // M4: ids that cannot be resolved (e.g. RLS hides draft tracks
  // before the user_roles row exists) are returned as droppedTrackIds
  // so the UI can warn instead of silently dropping them.
  // C5: NEVER delete-all-then-insert. Insert/upsert the wanted rows
  // FIRST (positions included — playlist_tracks PK is
  // (playlist_id, track_id), so upsert also fixes moved positions),
  // THEN delete only the rows the admin actually removed. If the
  // insert fails, the old membership is still intact.
  let droppedTrackIds = []
  if (Array.isArray(trackIds)) {
    const dbIds = await resolveTrackDbIds(trackIds)
    droppedTrackIds = trackIds.filter((id) => !dbIds.get(id))
    const wanted = trackIds.map((id) => dbIds.get(id)).filter(Boolean)
    const { data: current, error: currentError } = await supabase
      .from('playlist_tracks')
      .select('track_id')
      .eq('playlist_id', saved.id)
    if (currentError) throw currentError
    const currentIds = new Set((current || []).map((r) => r.track_id))
    const wantedSet = new Set(wanted)
    const rows = wanted.map((track_id, i) => ({ playlist_id: saved.id, track_id, position: i }))
    if (rows.length > 0) {
      const upserted = rowsOrThrow(
        await supabase
          .from('playlist_tracks')
          .upsert(rows, { onConflict: 'playlist_id,track_id' })
          .select('track_id'),
      )
      if (upserted.length !== rows.length) {
        throw new Error(
          `Playlist saved, but only ${upserted.length} of ${rows.length} track(s) could be added`,
        )
      }
    }
    const toDelete = [...currentIds].filter((id) => !wantedSet.has(id))
    if (toDelete.length > 0) {
      const deleted = rowsOrThrow(
        await supabase
          .from('playlist_tracks')
          .delete()
          .eq('playlist_id', saved.id)
          .in('track_id', toDelete)
          .select('track_id'),
      )
      if (deleted.length !== toDelete.length) {
        throw new Error(
          `Playlist saved, but only ${deleted.length} of ${toDelete.length} removed track(s) could be deleted`,
        )
      }
    }
  }

  await invalidateAfterWrite()
  // Item #14: audit the playlist save (best-effort, after the write).
  void logAdminAction(isEdit ? 'playlist.update' : 'playlist.create', 'playlist', saved.id, {
    title: row.title_en,
  })
  return { ...uiPlaylist, id: saved.id, cover: coverUrl, droppedTrackIds }
}

export async function deletePlaylistFromSupabase(uiPlaylist) {
  const playlistId = await resolvePlaylistDbId(uiPlaylist)
  if (!playlistId) throw new Error('Playlist not found in Supabase')
  // C3: .select() proves the row was really deleted.
  rowsOrThrow(await supabase.from('playlists').delete().eq('id', playlistId).select('id'))
  await invalidateAfterWrite()
  // Item #14: audit the delete (best-effort, after the write).
  void logAdminAction('playlist.delete', 'playlist', playlistId, {
    title: uiPlaylist?.titleEn || uiPlaylist?.name || null,
  })
}

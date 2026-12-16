// Admin album writes.
// Split from supabaseAdmin.js (item #11, 29 Nov 2026):
// verbatim move, behaviour identical.

import { supabase } from '../supabase.js'
import { isUuid, resolveTrackDbIds } from '../catalog/catalogIds.js'
import { slugify, dbStatus, singleRowOrThrow, rowsOrThrow } from './adminDb.js'
import { uploadCover } from './adminUploads.js'
import { resolveAlbumDbId, resolveArtistId } from './adminResolve.js'
import { invalidateAfterWrite } from './adminErrors.js'
import { logAdminAction } from '../auditLog.js'


// ---------------------------------------------------------------------------
// Albums
// ---------------------------------------------------------------------------
export async function saveAlbumToSupabase(uiAlbum, { coverFile = null, trackIds = [], trackIdsLoaded = true } = {}) {
  const title = (uiAlbum.titleEn || '').trim() || (uiAlbum.titleTa || '').trim()
  if (!title) throw new Error('An album title is required.')
  // C5: never save membership from a list that is not loaded yet —
  // an empty snapshot while the list is still loading would null
  // every real member. Callers pass trackIdsLoaded=false while
  // useTracks is still loading; the save is refused instead of
  // wiping membership.
  if (!trackIdsLoaded) {
    throw new Error('Track list is not loaded yet — wait for it to load, then save again.')
  }
  const albumId = await resolveAlbumDbId(uiAlbum)
  const isEdit = Boolean(albumId)
  let coverUrl = uiAlbum.cover || null
  if (typeof coverUrl === 'string' && (coverUrl.startsWith('data:') || coverUrl.startsWith('blob:'))) coverUrl = null
  if (coverFile) coverUrl = await uploadCover(coverFile, slugify(uiAlbum.titleEn || uiAlbum.titleTa))

  const artistId = isUuid(uiAlbum.artistId)
    ? uiAlbum.artistId
    : await resolveArtistId(uiAlbum.artist || uiAlbum.artistId)
  const row = {
    title_en: title,
    title_ta: (uiAlbum.titleTa || '').trim() || null,
    artist_id: artistId,
    genre: uiAlbum.genre || null,
    cover_url: coverUrl,
    release_date: uiAlbum.releaseDate || null,
    status: dbStatus(uiAlbum.status || 'published'),
  }
  // M30: never silently reassign to the first artist alphabetically —
  // a missing artist is an error the admin must fix.
  if (!row.artist_id) {
    throw new Error('Artist not found in Supabase — pick an artist that exists in the database')
  }

  let saved
  if (isEdit) {
    saved = singleRowOrThrow(
      await supabase.from('albums').update(row).eq('id', albumId).select('id').single(),
    )
  } else {
    saved = singleRowOrThrow(
      await supabase.from('albums').insert(row).select('id').single(),
    )
  }

  // Track membership: tracks.album_id is the ordering source of truth
  // (albums have no trackIds column). Sync it to the editor's list.
  // M4: ids that cannot be resolved (e.g. RLS hides draft tracks
  // before the user_roles row exists) are returned as droppedTrackIds
  // so the UI can warn instead of silently dropping them.
  // L4: membership update failures are collected and thrown — the
  // album row itself saved, but the caller must know the sync failed.
  let droppedTrackIds = []
  if (Array.isArray(trackIds)) {
    const dbIds = await resolveTrackDbIds(trackIds)
    droppedTrackIds = trackIds.filter((id) => !dbIds.get(id))
    const wanted = new Set(trackIds.map((id) => dbIds.get(id)).filter(Boolean))
    const { data: current, error: currentError } = await supabase
      .from('tracks')
      .select('id')
      .eq('album_id', saved.id)
    if (currentError) throw currentError
    const membershipErrors = []
    // N+1 batch fix (16 Dec 2026): one chunked `.in()` update per
    // direction instead of one request per track. C3 still holds:
    // .select() returns the rows that actually changed, so any id
    // missing from the result (RLS-blocked) is reported per track.
    const batchMembership = async (albumId, ids) => {
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100)
        try {
          const rows = rowsOrThrow(
            await supabase.from('tracks').update({ album_id: albumId }).in('id', chunk).select('id'),
          )
          const done = new Set(rows.map((r) => r.id))
          for (const id of chunk) if (!done.has(id)) membershipErrors.push(id)
        } catch {
          membershipErrors.push(...chunk)
        }
      }
    }
    await batchMembership(null, (current || []).map((r) => r.id).filter((id) => !wanted.has(id)))
    await batchMembership(saved.id, [...wanted])
    if (membershipErrors.length > 0) {
      throw new Error(
        `Album saved, but membership could not be updated for ${membershipErrors.length} track(s)`,
      )
    }
  }

  await invalidateAfterWrite()
  // Item #14: audit the album save (best-effort, after the write).
  void logAdminAction(isEdit ? 'album.update' : 'album.create', 'album', saved.id, {
    title,
    status: row.status,
  })
  return { ...uiAlbum, id: saved.id, cover: coverUrl, droppedTrackIds }
}

export async function deleteAlbumFromSupabase(uiAlbum) {
  const albumId = await resolveAlbumDbId(uiAlbum)
  if (!albumId) throw new Error('Album not found in Supabase')
  // C3: .select() proves the row was really deleted.
  rowsOrThrow(await supabase.from('albums').delete().eq('id', albumId).select('id'))
  await invalidateAfterWrite()
  // Item #14: audit the delete (best-effort, after the write).
  void logAdminAction('album.delete', 'album', albumId, { title: uiAlbum?.titleEn || null })
}

// Admin artist writes (no photo column — photo URL is returned).
// Split from supabaseAdmin.js (item #11, 29 Nov 2026):
// verbatim move, behaviour identical.

import { supabase } from '../supabase.js'
import { slugify, singleRowOrThrow, rowsOrThrow } from './adminDb.js'
import { uploadCover } from './adminUploads.js'
import { resolveArtistDbId } from './adminResolve.js'
import { invalidateAfterWrite } from './adminErrors.js'
import { logAdminAction } from '../auditLog.js'

// ---------------------------------------------------------------------------
// Artists (no photo column — photo upload URL is returned for a local
// override; see ArtistsAdmin)
// ---------------------------------------------------------------------------
export async function saveArtistToSupabase(uiArtist, { photoFile = null } = {}) {
  const artistId = await resolveArtistDbId(uiArtist)
  const isEdit = Boolean(artistId)
  const socials = {}
  for (const [k, v] of Object.entries(uiArtist.socials || {})) {
    if (typeof v === 'string' && v.trim()) socials[k] = v.trim()
  }
  let photoUrl = null
  if (photoFile) photoUrl = await uploadCover(photoFile, slugify(uiArtist.name || uiArtist.nameTa))

  const row = {
    name: (uiArtist.name || '').trim() || (uiArtist.nameTa || '').trim(),
    name_ta: (uiArtist.nameTa || '').trim() || null,
    bio_en: (uiArtist.bioEn || '').trim() || null,
    bio_ta: (uiArtist.bioTa || '').trim() || null,
    socials,
  }
  let saved
  if (isEdit) {
    saved = singleRowOrThrow(
      await supabase.from('artists').update(row).eq('id', artistId).select('id').single(),
    )
  } else {
    saved = singleRowOrThrow(
      await supabase.from('artists').insert(row).select('id').single(),
    )
  }
  await invalidateAfterWrite()
  // Item #14: audit the artist save (best-effort, after the write).
  void logAdminAction(isEdit ? 'artist.update' : 'artist.create', 'artist', saved.id, {
    name: row.name,
  })
  return { id: saved.id, photoUrl }
}

/**
 * Pasted-report C4: deleting an artist cascades (001 on delete
 * cascade) to ALL of their albums + tracks. Count the dependents
 * first — the caller shows the counts and must pass
 * { confirmCascade: true } (after a typed-name confirmation) before
 * the delete runs. Without it, a non-empty artist is never deleted.
 */
export async function countArtistDependents(uiArtist) {
  const artistId = await resolveArtistDbId(uiArtist)
  if (!artistId) return { artistId: null, albums: 0, tracks: 0 }
  const [albumsRes, tracksRes] = await Promise.all([
    supabase.from('albums').select('id').eq('artist_id', artistId),
    supabase.from('tracks').select('id').eq('artist_id', artistId),
  ])
  if (albumsRes.error) throw albumsRes.error
  if (tracksRes.error) throw tracksRes.error
  return {
    artistId,
    albums: Array.isArray(albumsRes.data) ? albumsRes.data.length : 0,
    tracks: Array.isArray(tracksRes.data) ? tracksRes.data.length : 0,
  }
}

export async function deleteArtistFromSupabase(uiArtist, { confirmCascade = false } = {}) {
  const { artistId, albums, tracks } = await countArtistDependents(uiArtist)
  if (!artistId) throw new Error('Artist not found in Supabase')
  if ((albums > 0 || tracks > 0) && !confirmCascade) {
    throw new Error(
      `Cannot delete this artist yet — ${albums} album(s) and ${tracks} track(s) still belong to them. Move or delete those first, or confirm the cascade by typing the artist name.`,
    )
  }
  // C3: .select() proves the row was really deleted.
  rowsOrThrow(await supabase.from('artists').delete().eq('id', artistId).select('id'))
  await invalidateAfterWrite()
  // Item #14: audit the delete (best-effort, after the write).
  void logAdminAction('artist.delete', 'artist', artistId, { name: uiArtist?.name || null })
}

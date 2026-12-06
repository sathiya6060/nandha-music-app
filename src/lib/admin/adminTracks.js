// Admin track + lyrics writes.
// Split from supabaseAdmin.js (item #11, 29 Nov 2026):
// verbatim move, behaviour identical.

import { supabase } from '../supabase.js'
import { reportError } from '../monitoring.js'
import { isUuid } from '../catalog/catalogIds.js'
import { slugify, dbStatus, singleRowOrThrow, rowsOrThrow } from './adminDb.js'
import { uploadAudio, uploadCover, getAudioDurationSec, uploadSubmissionAudio, uploadSubmissionCover, moveSubmissionAudio } from './adminUploads.js'
import { resolveArtistId, resolveAlbumId } from './adminResolve.js'
import { invalidateAfterWrite } from './adminErrors.js'
import { logAdminAction } from '../auditLog.js'
import { validateSubmission } from '../releaseScheduling.js'


// ---------------------------------------------------------------------------
// Tracks
// ---------------------------------------------------------------------------
/**
 * C7: read the stored audio URLs for a track, so an edit that does
 * not replace the audio keeps them. A local /assets/ path (or any
 * non-storage path) in the edit payload means "keep", never null —
 * nulling it would silently un-publish the track's audio.
 */
async function fetchExistingAudioUrls({ dbId, id, slug }) {
  try {
    let query = supabase.from('tracks').select('audio_128_url, audio_320_url')
    if (dbId || isUuid(id)) query = query.eq('id', dbId || id)
    else if (slug) query = query.eq('slug', slug)
    else return { audio128: null, audio320: null }
    const { data, error } = await query.maybeSingle()
    if (error || !data) return { audio128: null, audio320: null }
    return { audio128: data.audio_128_url || null, audio320: data.audio_320_url || null }
  } catch {
    return { audio128: null, audio320: null }
  }
}

export async function saveTrackToSupabase(uiTrack, { audioFile = null, coverFile = null } = {}) {
  const slug = uiTrack.slug || slugify(uiTrack.titleEn || uiTrack.titleTa)
  const isEdit = Boolean(uiTrack.dbId) || isUuid(uiTrack.id)

  let audioPath128 = uiTrack.audio128 || null
  let audioPath320 = uiTrack.audio320 || null
  // Storage paths only: a local /assets path or data URL is not an
  // object path. C7: on an edit without a new audio file, such a path
  // means "keep the stored audio" — read it from the DB instead of
  // nulling the track's audio (which silently broke playback).
  const isStoragePath = (v) => typeof v === 'string' && /^audio\//.test(v)
  if (!audioFile && (!isStoragePath(audioPath128) || !isStoragePath(audioPath320))) {
    const existing = await fetchExistingAudioUrls({ dbId: uiTrack.dbId, id: uiTrack.id, slug })
    if (!isStoragePath(audioPath128)) audioPath128 = existing.audio128
    if (!isStoragePath(audioPath320)) audioPath320 = existing.audio320
  }
  if (!isStoragePath(audioPath128)) audioPath128 = null
  if (!isStoragePath(audioPath320)) audioPath320 = null
  if (audioFile) {
    const path = await uploadAudio(audioFile, slug)
    audioPath128 = path
    audioPath320 = path
  }

  // M5: a track may NOT be published without audio. This check runs
  // before any DB work (fail fast) and before the cover upload.
  const wantPublish = dbStatus(uiTrack.status) === 'published'
  const hasAudio = Boolean(audioPath128 || audioPath320)
  if (wantPublish && !hasAudio) {
    throw new Error('Add an audio file before publishing')
  }

  let coverUrl = uiTrack.cover || null
  if (typeof coverUrl === 'string' && (coverUrl.startsWith('data:') || coverUrl.startsWith('blob:'))) {
    // Data/blob URLs cannot be stored; re-upload instead.
    coverUrl = null
  }
  if (coverFile) coverUrl = await uploadCover(coverFile, slug)

  // Prefer a uuid id; a fallback string id ('nandha-music') is NOT a
  // DB id — resolve by display name instead.
  const artistId = isUuid(uiTrack.artistId)
    ? uiTrack.artistId
    : await resolveArtistId(uiTrack.artist || uiTrack.artistId)
  const albumId = isUuid(uiTrack.albumId)
    ? uiTrack.albumId
    : await resolveAlbumId(uiTrack.album || uiTrack.albumId)

  // M5: a track may NOT be published without audio (checked above,
  // before any DB work). Drafts keep the 180s placeholder below ONLY
  // as an invisible draft default — it never reaches listeners,
  // because publish requires real audio with a real duration (from
  // the file, or from the stored row on edit).
  let durationSec = Number(uiTrack.durationSec) || 0
  if (!durationSec && audioFile) durationSec = (await getAudioDurationSec(audioFile)) || 0
  if (!durationSec && wantPublish) {
    // Published and no duration could be read from the file or the
    // stored row — never show a fabricated duration to listeners.
    throw new Error('Could not read the audio duration — try another audio file')
  }
  if (!durationSec) durationSec = 180 // Draft-only placeholder (see M5 note above).

  const row = {
    slug,
    title_en: (uiTrack.titleEn || '').trim() || (uiTrack.titleTa || '').trim(),
    title_ta: (uiTrack.titleTa || '').trim() || null,
    artist_id: artistId,
    album_id: albumId,
    composer: (uiTrack.composer || '').trim() || null,
    // M2: these columns exist since 002_gapfix_columns.sql — they
    // used to be silently dropped on the Supabase path.
    lyricist: (uiTrack.lyricist || '').trim() || null,
    genre: uiTrack.genre || 'Melody',
    language: uiTrack.language || 'Tamil',
    duration_sec: durationSec,
    audio_128_url: audioPath128,
    audio_320_url: audioPath320,
    cover_url: coverUrl,
    status: dbStatus(uiTrack.status),
    release_date: uiTrack.releaseDate || null,
    hook_start_sec: Math.max(0, Number(uiTrack.hookStartSec) || 0),
    hook_duration_sec: Math.max(1, Number(uiTrack.hookDurationSec) || 30),
    description: (uiTrack.description || '').trim() || null,
    story: (uiTrack.storyTa || uiTrack.story || '').trim() || null,
    scheduled_at: uiTrack.scheduledAt || null,
    // Item 17: review columns ONLY when the caller sets them (the
    // artist submit path). The admin editor never sets them, so admin
    // saves keep working before migration 013 is applied (a 42703
    // on a missing column must fail loudly, never silently drop).
    ...(uiTrack.reviewStatus
      ? { review_status: uiTrack.reviewStatus, submitted_by: uiTrack.submittedBy || null }
      : {}),
  }
  if (!row.artist_id) {
    throw new Error('Artist not found in Supabase — pick an artist that exists in the database')
  }

  const TRACK_SELECT =
    'id, slug, title_en, title_ta, artist_id, album_id, composer, lyricist, genre, language, duration_sec, audio_128_url, audio_320_url, cover_url, status, plays, release_date, hook_start_sec, hook_duration_sec, description, story, scheduled_at'

  let saved
  if (isEdit) {
    // C3: .single() maps "0 rows affected" (RLS blocked the write)
    // to the no-rows error instead of a cryptic PGRST116.
    saved = singleRowOrThrow(
      await supabase
        .from('tracks')
        .update(row)
        .eq('id', uiTrack.dbId || uiTrack.id)
        .select(TRACK_SELECT)
        .single(),
    )
  } else {
    // C-H2 (full audit, batch 2): a new track is a plain INSERT, never
    // an upsert on slug. The old upsert silently OVERWROTE the
    // existing track whenever two titles slugified the same way
    // (same title, or titles differing only by punctuation/case) —
    // the first track's audio, cover and plays were replaced without
    // any warning. A slug collision now fails loudly (23505) with a
    // message telling the admin to change the title or edit the
    // existing track instead. Retries no longer dedupe by slug — a
    // retried save after a failed lyrics write creates a second row
    // only if the first save actually committed; the editor's save
    // flow navigates to the saved row's edit page, so a retry edits
    // rather than re-creates.
    let insertResult
    try {
      insertResult = await supabase
        .from('tracks')
        .insert(row)
        .select(TRACK_SELECT)
        .single()
    } catch (err) {
      if (err?.code === '23505') {
        throw new Error(
          `A track with this title already exists (slug "${row.slug}"). Change the title or edit the existing track instead of creating a new one.`,
        )
      }
      throw err
    }
    if (insertResult?.error?.code === '23505') {
      throw new Error(
        `A track with this title already exists (slug "${row.slug}"). Change the title or edit the existing track instead of creating a new one.`,
      )
    }
    saved = singleRowOrThrow(insertResult)
  }

  // Plain-text lyrics from the editor -> lyrics table (ta + en rows).
  // M3: a lyrics failure is REPORTED (lyricsOk/lyricsError on the
  // returned object) — the editor shows a warning and stays on the
  // form instead of navigating away as if everything succeeded.
  const taLines = Array.isArray(uiTrack.lyricsTa) ? uiTrack.lyricsTa : []
  const enLines = Array.isArray(uiTrack.lyricsEn) ? uiTrack.lyricsEn : []
  let lyricsOk = true
  let lyricsError = null
  try {
    await saveLyricsToSupabase(saved.id, {
      ta: taLines,
      en: enLines,
      synced: false,
    })
  } catch (err) {
    lyricsOk = false
    lyricsError = err?.message || String(err)
    reportError(err, { source: 'supabaseAdmin', table: 'lyrics', op: 'write' })
  }

  await invalidateAfterWrite(slug)
  // Item #14: audit the save. A save that leaves the track published
  // logs 'track.publish' (publishing is the security-relevant event —
  // it makes content public); any other save logs create/update.
  // Best-effort: logAdminAction never throws, and the log is fired
  // after the write succeeded, so it can never fail the save.
  void logAdminAction(
    saved.status === 'published' ? 'track.publish' : isEdit ? 'track.update' : 'track.create',
    'track',
    saved.id,
    { slug: saved.slug, title: saved.title_en, status: saved.status },
  )
  return {
    id: saved.slug,
    slug: saved.slug,
    dbId: saved.id,
    titleEn: saved.title_en,
    titleTa: saved.title_ta,
    artistId: saved.artist_id,
    artist: uiTrack.artist || '',
    composer: saved.composer,
    lyricist: saved.lyricist || '',
    albumId: saved.album_id,
    album: uiTrack.album || '',
    genre: saved.genre,
    language: saved.language,
    durationSec: saved.duration_sec,
    audio128: saved.audio_128_url,
    audio320: saved.audio_320_url,
    cover: saved.cover_url,
    status: saved.status,
    plays: Number(saved.plays) || 0,
    releaseDate: saved.release_date,
    hookStartSec: saved.hook_start_sec ?? 0,
    hookDurationSec: saved.hook_duration_sec ?? 30,
    description: saved.description || '',
    storyTa: saved.story || '',
    scheduledAt: saved.scheduled_at || null,
    lyricsTa: taLines,
    lyricsEn: enLines,
    lyricsOk,
    lyricsError,
  }
}

// ---------------------------------------------------------------------------
// Artist self-service (item 17, 29 Nov 2026)
// ---------------------------------------------------------------------------
/**
 * Submit a track into the admin review queue. Validates first (no
 * upload starts on an incomplete submission), uploads the audio to
 * the submissions/ prefix, then saves the track as draft +
 * review_status 'pending' via saveTrackToSupabase. The DB guard
 * trigger (013) forces the same values server-side, so a forged
 * client cannot self-publish or self-approve.
 */
export async function submitTrackForReview(uiTrack, { audioFile = null, coverFile = null, userId = null } = {}) {
  const errors = validateSubmission({
    titleEn: uiTrack?.titleEn,
    titleTa: uiTrack?.titleTa,
    artistId: uiTrack?.artistId,
    audioFile,
  })
  if (errors.length > 0) {
    const err = new Error(`Submission is incomplete: ${errors.join(', ')}`)
    err.code = 'invalid-submission'
    err.fields = errors
    throw err
  }
  if (!userId) throw new Error('Sign in to submit a track')
  const slug = slugify(uiTrack.titleEn || uiTrack.titleTa)
  const audioPath = await uploadSubmissionAudio(audioFile, slug, userId)
  let coverUrl = null
  if (coverFile) coverUrl = await uploadSubmissionCover(coverFile, slug, userId)
  const durationSec = (await getAudioDurationSec(audioFile)) || 0
  return saveTrackToSupabase(
    {
      ...uiTrack,
      slug,
      status: 'draft',
      reviewStatus: 'pending',
      submittedBy: userId,
      audio128: audioPath,
      audio320: audioPath,
      cover: coverUrl,
      durationSec,
    },
    { audioFile: null, coverFile: null },
  )
}

/**
 * Admin review decision. Approve relocates a submissions/ audio file
 * to the live `audio/<slug>.mp3` path FIRST (get-audio-url only
 * mints for that exact path) and only then marks the track approved
 * — a failed move aborts the approval, so the queue never shows an
 * approved track whose audio cannot play. Reject only flips the
 * review columns. Throws NO_ROWS_ERROR when RLS blocks the write.
 */
export async function reviewTrack(dbId, decision, { note = '', reviewerId = null } = {}) {
  if (decision !== 'approved' && decision !== 'rejected') {
    throw new Error('Unknown review decision')
  }
  if (!dbId) throw new Error('No track selected')
  const now = new Date().toISOString()
  if (decision === 'rejected') {
    rowsOrThrow(
      await supabase
        .from('tracks')
        .update({ review_status: 'rejected', review_note: note || null, reviewed_at: now, reviewed_by: reviewerId })
        .eq('id', dbId)
        .select('id'),
    )
    return { dbId, decision, audioMoved: false }
  }
  const row = singleRowOrThrow(
    await supabase
      .from('tracks')
      .select('id, slug, audio_128_url, audio_320_url')
      .eq('id', dbId)
      .single(),
  )
  const audioPath = row.audio_128_url || row.audio_320_url || null
  let newAudio = null
  if (audioPath && String(audioPath).startsWith('audio/submissions/')) {
    const dest = `audio/${row.slug}.mp3`
    const moved = await moveSubmissionAudio(dbId)
    if (moved?.provider === 'tigris') {
      newAudio = moved.path || dest
    } else if (moved?.provider === 'supabase') {
      const { error } = await supabase.storage.from('audio').move(audioPath, dest)
      if (error) throw error
      newAudio = dest
    } else {
      throw new Error('Audio move failed')
    }
  }
  const patch = {
    review_status: 'approved',
    review_note: note || null,
    reviewed_at: now,
    reviewed_by: reviewerId,
  }
  if (newAudio) {
    patch.audio_128_url = newAudio
    patch.audio_320_url = newAudio
  }
  rowsOrThrow(
    await supabase.from('tracks').update(patch).eq('id', dbId).select('id'),
  )
  await invalidateAfterWrite(row.slug)
  return { dbId, decision, audioMoved: Boolean(newAudio) }
}

export async function deleteTrackFromSupabase(uiTrack) {
  const column = uiTrack.dbId || isUuid(uiTrack.id) ? 'id' : 'slug'
  const value = uiTrack.dbId || uiTrack.id
  // C3: .select() proves the row was really deleted — an RLS-blocked
  // delete returns 0 rows with no error, which used to report success.
  rowsOrThrow(await supabase.from('tracks').delete().eq(column, value).select('id'))
  await invalidateAfterWrite(uiTrack.slug || uiTrack.id)
  // Item #14: audit the delete (best-effort, after the write).
  void logAdminAction('track.delete', 'track', value, { slug: uiTrack.slug || null })
}

// ---------------------------------------------------------------------------
// Lyrics (synced or plain). lines: [{ time: 'mm:ss', ta, en }]
// ---------------------------------------------------------------------------
function timeToSec(time) {
  if (!time) return null
  const m = String(time).trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return null
  return Number(m[1]) * 60 + Number(m[2])
}

export async function saveLyricsToSupabase(trackDbId, { ta = [], en = [], lines = null, synced = false } = {}) {
  if (!trackDbId) throw new Error('No track selected')
  const taLines = lines
    ? lines.map((l) => ({ text: l.ta || '', startSec: timeToSec(l.time) }))
    : (Array.isArray(ta) ? ta : []).map((text) => ({ text: String(text), startSec: null }))
  const enLines = lines
    ? lines.map((l) => ({ text: l.en || '', startSec: timeToSec(l.time) }))
    : (Array.isArray(en) ? en : []).map((text) => ({ text: String(text), startSec: null }))
  const isSynced = synced || taLines.some((l) => l.startSec != null) || enLines.some((l) => l.startSec != null)

  for (const [lang, rows] of [['ta', taLines], ['en', enLines]]) {
    const cleaned = rows.filter((l) => l.text && l.text.trim())
    if (cleaned.length === 0) {
      // M3: a failed delete (e.g. RLS before the user_roles row
      // exists) must throw — the caller reports it instead of
      // showing success while old lyrics stay in place.
      const { error: deleteError } = await supabase
        .from('lyrics')
        .delete()
        .eq('track_id', trackDbId)
        .eq('lang', lang)
      if (deleteError) throw deleteError
      continue
    }
    // C3: .select() proves the upsert landed — an RLS-blocked upsert
    // returns 0 rows with no error.
    rowsOrThrow(
      await supabase
        .from('lyrics')
        .upsert(
          { track_id: trackDbId, lang, lines: cleaned, synced: isSynced },
          { onConflict: 'track_id,lang' },
        )
        .select('track_id'),
    )
  }
  await invalidateAfterWrite()
  // Item #14: audit the lyrics save (best-effort, after the write).
  void logAdminAction('lyrics.update', 'lyrics', trackDbId, { synced: isSynced })
}

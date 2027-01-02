// Admin track + lyrics writes.
// Split from supabaseAdmin.js (item #11, 29 Nov 2026):
// verbatim move, behaviour identical.

import { supabase } from '../supabase.js'
import { reportError } from '../monitoring.js'
import { isUuid } from '../catalog/catalogIds.js'
import { slugify, dbStatus, singleRowOrThrow, rowsOrThrow } from './adminDb.js'
import { uploadAudio, uploadCover, getAudioDurationSec, uploadSubmissionAudio, uploadSubmissionCover, moveSubmissionAudio, uploadPreviewClip, makePreviewClipOnServer, deleteOrphanAudio, deleteSubmissionOrphanAudio } from './adminUploads.js'
import { makePreviewClip, PREVIEW_SECONDS } from './previewClip.js'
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
// Review fix (10 Dec 2026, M2/M8): the same one-row read also returns
// the stored status + review_status, so an edit can refuse to publish
// a pending/rejected submission and the audit log can tell a real
// publish/unpublish from a plain update. `found: false` = unknown.
async function fetchExistingTrackState({ dbId, id, slug }) {
  const none = { found: false, audio128: null, audio320: null, status: null, reviewStatus: null }
  try {
    let query = supabase.from('tracks').select('audio_128_url, audio_320_url, status, review_status')
    if (dbId || isUuid(id)) query = query.eq('id', dbId || id)
    else if (slug) query = query.eq('slug', slug)
    else return none
    const { data, error } = await query.maybeSingle()
    if (error || !data) return none
    return {
      found: true,
      audio128: data.audio_128_url || null,
      audio320: data.audio_320_url || null,
      status: data.status || null,
      reviewStatus: data.review_status || null,
    }
  } catch {
    return none
  }
}

function duplicateSlugError(slug) {
  return new Error(
    `A track with this title already exists (slug "${slug}"). Change the title or edit the existing track instead of creating a new one.`,
  )
}

/**
 * Review fix (10 Dec 2026, H1): the admin audio key is fixed
 * (audio/<slug>.mp3) and the upload overwrites it, so a NEW track
 * whose slug is already taken must fail BEFORE any upload — the
 * 23505 on the INSERT came too late (the other track's live audio
 * was already replaced). A failed check also stops the save: we
 * never upload over a key we could not prove is free.
 */
async function assertSlugAvailable(slug) {
  const { data, error } = await supabase.from('tracks').select('id').eq('slug', slug).maybeSingle()
  if (error) throw error
  if (data) throw duplicateSlugError(slug)
}

/** Failed CREATE after audio upload: remove orphan audio/<slug>.mp3
 * (server refuses if any track owns it) so retry is not blocked 409. */
async function cleanupOrphan(slug, isEdit, audioFile) {
  if (!isEdit && audioFile) await deleteOrphanAudio(slug).catch(() => false)
}

/**
 * P1-3 (10 Dec 2026): best-effort guest preview clip for a just-saved
 * track whose audio was uploaded in this save. Cuts the first 5 s of
 * the admin's MP3 in the browser (frame-level, no re-encode) and
 * uploads it to previews/<slug>-preview.mp3 — the key get-audio-url
 * action "preview" derives from audio/<slug>.mp3. Runs AFTER the row
 * is saved because the server only accepts a preview for an existing
 * track id whose slug matches. Returns true when the clip is stored,
 * false otherwise; never throws — a failure is reported (reportError,
 * no console) and the track save still succeeds.
 */
async function createGuestPreviewClip(audioFile, saved) {
  const audioPath = String(saved?.audio_128_url || saved?.audio_320_url || '')
  if (!saved?.id || !saved?.slug || audioPath !== `audio/${saved.slug}.mp3`) {
    reportError(new Error('Guest preview clip skipped: audio path does not match the track slug'), {
      source: 'supabaseAdmin',
      op: 'write',
      kind: 'preview-clip-path',
    })
    return false
  }
  let clip = null
  try {
    clip = await makePreviewClip(audioFile, PREVIEW_SECONDS)
  } catch {
    clip = null
  }
  if (!clip) {
    reportError(new Error('Guest preview clip could not be cut (not a parseable MP3)'), {
      source: 'supabaseAdmin',
      op: 'write',
      kind: 'preview-clip-cut',
    })
    return false
  }
  try {
    await uploadPreviewClip(clip, saved.slug, saved.id)
    return true
  } catch (err) {
    reportError(err, { source: 'supabaseAdmin', op: 'write', kind: 'preview-clip-upload' })
    return false
  }
}

const REVIEW_BLOCKS_PUBLISH_ERROR =
  'This track is an artist submission that has not been approved — approve it in the Review queue before publishing or scheduling it'

export async function saveTrackToSupabase(uiTrack, { audioFile = null, coverFile = null, writeLyrics = false } = {}) {
  const slug = uiTrack.slug || slugify(uiTrack.titleEn || uiTrack.titleTa)
  const isEdit = Boolean(uiTrack.dbId) || isUuid(uiTrack.id)
  const targetStatus = dbStatus(uiTrack.status)

  let existingState = null
  const loadExisting = async () => {
    if (!existingState) {
      existingState = await fetchExistingTrackState({ dbId: uiTrack.dbId, id: uiTrack.id, slug })
    }
    return existingState
  }
  if (isEdit) await loadExisting()

  if (targetStatus === 'published' || targetStatus === 'scheduled') {
    const storedReview = existingState?.found ? existingState.reviewStatus : null
    const reviewStatus = storedReview || uiTrack.reviewStatus || null
    if (reviewStatus === 'pending' || reviewStatus === 'rejected') {
      throw new Error(REVIEW_BLOCKS_PUBLISH_ERROR)
    }
  }

  if (!isEdit && audioFile) await assertSlugAvailable(slug)

  let audioPath128 = uiTrack.audio128 || null
  let audioPath320 = uiTrack.audio320 || null
  const isStoragePath = (v) => typeof v === 'string' && /^audio\//.test(v)
  if (!audioFile && (!isStoragePath(audioPath128) || !isStoragePath(audioPath320))) {
    const existing = await loadExisting()
    if (!isStoragePath(audioPath128)) audioPath128 = existing.audio128
    if (!isStoragePath(audioPath320)) audioPath320 = existing.audio320
  }
  if (!isStoragePath(audioPath128)) audioPath128 = null
  if (!isStoragePath(audioPath320)) audioPath320 = null
  if (audioFile) {
    const editId = isEdit ? (uiTrack.dbId || uiTrack.id) : null
    const path = await uploadAudio(audioFile, slug, editId)
    audioPath128 = path
    audioPath320 = path
  }

  const wantPublish = targetStatus === 'published'
  const hasAudio = Boolean(audioPath128 || audioPath320)
  if (wantPublish && !hasAudio) {
    await cleanupOrphan(slug, isEdit, audioFile)
    throw new Error('Add an audio file before publishing')
  }

  let coverUrl = uiTrack.cover || null
  if (typeof coverUrl === 'string' && (coverUrl.startsWith('data:') || coverUrl.startsWith('blob:'))) {
    coverUrl = null
  }
  if (coverFile) {
    try { coverUrl = await uploadCover(coverFile, slug) } catch (e) { await cleanupOrphan(slug, isEdit, audioFile); throw e }
  }

  const artistId = isUuid(uiTrack.artistId)
    ? uiTrack.artistId
    : await resolveArtistId(uiTrack.artist || uiTrack.artistId)
  const albumId = isUuid(uiTrack.albumId)
    ? uiTrack.albumId
    : await resolveAlbumId(uiTrack.album || uiTrack.albumId)

  let durationSec = Number(uiTrack.durationSec) || 0
  if (!durationSec && audioFile) durationSec = (await getAudioDurationSec(audioFile)) || 0
  if (!durationSec && wantPublish) {
    await cleanupOrphan(slug, isEdit, audioFile)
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
    ...(uiTrack.reviewStatus ? { review_status: uiTrack.reviewStatus } : {}),
    ...(uiTrack.reviewStatus && uiTrack.submittedBy ? { submitted_by: uiTrack.submittedBy } : {}),
  }
  if (!row.artist_id) {
    await cleanupOrphan(slug, isEdit, audioFile)
    throw new Error('Artist not found in Supabase — pick an artist that exists in the database')
  }

  const TRACK_SELECT =
    'id, slug, title_en, title_ta, artist_id, album_id, composer, lyricist, genre, language, duration_sec, audio_128_url, audio_320_url, cover_url, status, plays, release_date, hook_start_sec, hook_duration_sec, description, story, scheduled_at'

  let saved
  if (isEdit) {
    saved = singleRowOrThrow(
      await supabase
        .from('tracks')
        .update(row)
        .eq('id', uiTrack.dbId || uiTrack.id)
        .select(TRACK_SELECT)
        .single(),
    )
  } else {
    let insertResult
    try {
      insertResult = await supabase
        .from('tracks')
        .insert(row)
        .select(TRACK_SELECT)
        .single()
    } catch (err) {
      await cleanupOrphan(slug, isEdit, audioFile)
      if (err?.code === '23505') throw duplicateSlugError(row.slug)
      throw err
    }
    if (insertResult?.error) await cleanupOrphan(slug, isEdit, audioFile)
    if (insertResult?.error?.code === '23505') throw duplicateSlugError(row.slug)
    saved = singleRowOrThrow(insertResult)
  }

  const taLines = Array.isArray(uiTrack.lyricsTa) ? uiTrack.lyricsTa : []
  const enLines = Array.isArray(uiTrack.lyricsEn) ? uiTrack.lyricsEn : []
  let lyricsOk = true
  let lyricsError = null
  if (writeLyrics) {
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
  }

  let previewClipOk = null
  if (audioFile) previewClipOk = await createGuestPreviewClip(audioFile, saved)
  else if (saved.audio_128_url === `audio/${saved.slug}.mp3` || saved.audio_320_url === `audio/${saved.slug}.mp3`) {
    previewClipOk = await makePreviewClipOnServer(saved.slug, saved.id)
  }

  await invalidateAfterWrite(slug)
  const prevStatus = isEdit && existingState?.found ? existingState.status : null
  const statusKnown = !isEdit || Boolean(existingState?.found)
  const becamePublished = saved.status === 'published' && (!statusKnown || prevStatus !== 'published')
  const unpublished = prevStatus === 'published' && saved.status !== 'published'
  const auditDetails = { slug: saved.slug, title: saved.title_en, status: saved.status }
  if (unpublished) {
    auditDetails.event = 'unpublish'
    auditDetails.previous_status = prevStatus
  }
  void logAdminAction(
    becamePublished ? 'track.publish' : isEdit ? 'track.update' : 'track.create',
    'track',
    saved.id,
    auditDetails,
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
    previewClipOk,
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
  try {
    let coverUrl = null
    if (coverFile) coverUrl = await uploadSubmissionCover(coverFile, slug, userId)
    const durationSec = (await getAudioDurationSec(audioFile)) || 0
    return await saveTrackToSupabase(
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
      { audioFile: null, coverFile: null, writeLyrics: true },
    )
  } catch (e) {
    await deleteSubmissionOrphanAudio(slug, userId)
    throw e
  }
}

/** true / false when the storage listing answers, null when unknown. */
async function storageObjectExists(bucket, path) {
  try {
    const cut = path.lastIndexOf('/')
    const dir = cut >= 0 ? path.slice(0, cut) : ''
    const name = path.slice(cut + 1)
    const { data, error } = await supabase.storage.from(bucket).list(dir, { search: name })
    if (error || !Array.isArray(data)) return null
    return data.some((o) => o?.name === name)
  } catch {
    return null
  }
}

/**
 * Admin review decision. Approve relocates a submissions/ audio file
 * to the live `audio/<slug>.mp3` path FIRST (get-audio-url only
 * mints for that exact path) and only then marks the track approved
 * — a failed move aborts the approval, so the queue never shows an
 * approved track whose audio cannot play. Reject only flips the
 * review columns. Throws NO_ROWS_ERROR when RLS blocks the write.
 *
 * Review fix (10 Dec 2026, M3): both decisions require the row to
 * still be 'pending' (checked on read AND as a guard on the UPDATE),
 * so two admins or a stale queue cannot decide twice. Approve is
 * idempotent on retry: when an earlier attempt moved the audio but
 * the row UPDATE failed, the move is detected as already done (the
 * Tigris move-submission action does this server-side; the Supabase
 * fallback checks source gone + destination present) and the retry
 * just completes the row update. M8: both decisions are audited.
 */
/** Max length of an admin review note (also the input's maxLength). */
const REVIEW_NOTE_MAX = 500

export async function reviewTrack(dbId, decision, { note = '', reviewerId = null } = {}) {
  note = String(note ?? '').trim().slice(0, REVIEW_NOTE_MAX)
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
        .eq('review_status', 'pending')
        .select('id'),
    )
    void logAdminAction('track.update', 'track', dbId, { event: 'review_reject', note: note || null })
    return { dbId, decision, audioMoved: false }
  }
  const row = singleRowOrThrow(
    await supabase
      .from('tracks')
      .select('id, slug, audio_128_url, audio_320_url, review_status')
      .eq('id', dbId)
      .single(),
  )
  if (row.review_status !== 'pending') {
    throw new Error('This submission is no longer pending review — refresh the queue')
  }
  const audioPath = row.audio_128_url || row.audio_320_url || null
  let newAudio = null
  let movedPreviewOk = false
  if (audioPath && String(audioPath).startsWith('audio/submissions/')) {
    const dest = `audio/${row.slug}.mp3`
    const moved = await moveSubmissionAudio(dbId)
    // Security/broken-flow fix (2 Jan 2027, gate-rules PR): a 'tigris'
    // provider response with no real path and/or an explicit error
    // must NOT silently fall back to the default dest path and
    // proceed as approved — that let a failed move still flip
    // review_status to 'approved' with an unverified/broken audio
    // reference. Only a present moved.error or a missing/falsy
    // moved.path when one cannot be inferred safely is now a hard
    // failure; a genuinely successful move (moved.path set, or no
    // error and a derivable dest) still proceeds exactly as before.
    if (moved?.provider === 'tigris') {
      if (moved.error) throw new Error(`Audio move failed: ${moved.error}`)
      newAudio = moved.path || dest
      movedPreviewOk = moved.previewClipOk === true
    } else if (moved?.provider === 'supabase') {
      const { error } = await supabase.storage.from('audio').move(audioPath, dest)
      if (error) {
        const [sourceExists, destExists] = await Promise.all([
          storageObjectExists('audio', audioPath),
          storageObjectExists('audio', dest),
        ])
        if (sourceExists !== false || destExists !== true) throw error
      }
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
    await supabase
      .from('tracks')
      .update(patch)
      .eq('id', dbId)
      .eq('review_status', 'pending')
      .select('id'),
  )
  await invalidateAfterWrite(row.slug)
  void logAdminAction('track.update', 'track', dbId, {
    event: 'review_approve',
    slug: row.slug,
    audio_moved: Boolean(newAudio),
  })
  let previewClipOk = movedPreviewOk
  if (!previewClipOk) previewClipOk = await makePreviewClipOnServer(row.slug, dbId)
  return { dbId, decision, audioMoved: Boolean(newAudio), previewClipOk }
}

export async function deleteTrackFromSupabase(uiTrack) {
  const column = uiTrack.dbId || isUuid(uiTrack.id) ? 'id' : 'slug'
  const value = uiTrack.dbId || uiTrack.id
  rowsOrThrow(await supabase.from('tracks').delete().eq(column, value).select('id'))
  await invalidateAfterWrite(uiTrack.slug || uiTrack.id)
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
  const keptLines = lines
    ? lines.filter((l) => String(l?.ta || '').trim() || String(l?.en || '').trim())
    : null
  const taLines = keptLines
    ? keptLines.map((l) => ({ text: l.ta || '', startSec: timeToSec(l.time) }))
    : (Array.isArray(ta) ? ta : []).map((text) => ({ text: String(text), startSec: null }))
  const enLines = keptLines
    ? keptLines.map((l) => ({ text: l.en || '', startSec: timeToSec(l.time) }))
    : (Array.isArray(en) ? en : []).map((text) => ({ text: String(text), startSec: null }))
  const isSynced = synced || taLines.some((l) => l.startSec != null) || enLines.some((l) => l.startSec != null)

  for (const [lang, rows] of [['ta', taLines], ['en', enLines]]) {
    const cleaned = keptLines ? rows : rows.filter((l) => l.text && l.text.trim())
    if (cleaned.length === 0) {
      const { error: deleteError } = await supabase
        .from('lyrics')
        .delete()
        .eq('track_id', trackDbId)
        .eq('lang', lang)
      if (deleteError) throw deleteError
      continue
    }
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
  void logAdminAction('lyrics.update', 'lyrics', trackDbId, { synced: isSynced })
}

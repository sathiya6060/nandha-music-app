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
    // The preview action derives the clip name from the stored audio
    // basename; a different basename would never be found.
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

export const REVIEW_BLOCKS_PUBLISH_ERROR =
  'This track is an artist submission that has not been approved — approve it in the Review queue before publishing or scheduling it'

export async function saveTrackToSupabase(uiTrack, { audioFile = null, coverFile = null, writeLyrics = false } = {}) {
  const slug = uiTrack.slug || slugify(uiTrack.titleEn || uiTrack.titleTa)
  const isEdit = Boolean(uiTrack.dbId) || isUuid(uiTrack.id)
  const targetStatus = dbStatus(uiTrack.status)

  // One read of the stored row (edits always; creates only when the
  // audio paths need resolving, as before C7). Cached for this save.
  let existingState = null
  const loadExisting = async () => {
    if (!existingState) {
      existingState = await fetchExistingTrackState({ dbId: uiTrack.dbId, id: uiTrack.id, slug })
    }
    return existingState
  }
  if (isEdit) await loadExisting()

  // Review fix (10 Dec 2026, M2): a pending or rejected artist
  // submission may not go live (its audio is still under
  // audio/submissions/, which get-audio-url never mints). The stored
  // review_status wins on an edit; the payload's is the fallback.
  if (targetStatus === 'published' || targetStatus === 'scheduled') {
    const storedReview = existingState?.found ? existingState.reviewStatus : null
    const reviewStatus = storedReview || uiTrack.reviewStatus || null
    if (reviewStatus === 'pending' || reviewStatus === 'rejected') {
      throw new Error(REVIEW_BLOCKS_PUBLISH_ERROR)
    }
  }

  // H1: prove the slug is free before uploading over audio/<slug>.mp3.
  if (!isEdit && audioFile) await assertSlugAvailable(slug)

  let audioPath128 = uiTrack.audio128 || null
  let audioPath320 = uiTrack.audio320 || null
  // Storage paths only: a local /assets path or data URL is not an
  // object path. C7: on an edit without a new audio file, such a path
  // means "keep the stored audio" — read it from the DB instead of
  // nulling the track's audio (which silently broke playback).
  const isStoragePath = (v) => typeof v === 'string' && /^audio\//.test(v)
  if (!audioFile && (!isStoragePath(audioPath128) || !isStoragePath(audioPath320))) {
    const existing = await loadExisting()
    if (!isStoragePath(audioPath128)) audioPath128 = existing.audio128
    if (!isStoragePath(audioPath320)) audioPath320 = existing.audio320
  }
  if (!isStoragePath(audioPath128)) audioPath128 = null
  if (!isStoragePath(audioPath320)) audioPath320 = null
  if (audioFile) {
    // Edit flow: pass the owning track id so the server-side overwrite
    // guard lets this track replace its own audio/<slug>.mp3.
    const editId = isEdit ? (uiTrack.dbId || uiTrack.id) : null
    const path = await uploadAudio(audioFile, slug, editId)
    audioPath128 = path
    audioPath320 = path
  }

  // M5: a track may NOT be published without audio. This check runs
  // before any DB work (fail fast) and before the cover upload.
  const wantPublish = targetStatus === 'published'
  const hasAudio = Boolean(audioPath128 || audioPath320)
  if (wantPublish && !hasAudio) {
    await cleanupOrphan(slug, isEdit, audioFile)
    throw new Error('Add an audio file before publishing')
  }

  let coverUrl = uiTrack.cover || null
  if (typeof coverUrl === 'string' && (coverUrl.startsWith('data:') || coverUrl.startsWith('blob:'))) {
    // Data/blob URLs cannot be stored; re-upload instead.
    coverUrl = null
  }
  if (coverFile) {
    try { coverUrl = await uploadCover(coverFile, slug) } catch (e) { await cleanupOrphan(slug, isEdit, audioFile); throw e }
  }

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
    // Migration 029: submitted_by is no longer selectable by clients
    // (review fields come from tracks_review_info(), which may fail or
    // return nothing), so a list row's submittedBy can be null only
    // because it was not loaded. Write submitted_by ONLY when it is
    // known — never overwrite the stored submitter with null.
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
      await cleanupOrphan(slug, isEdit, audioFile)
      if (err?.code === '23505') throw duplicateSlugError(row.slug)
      throw err
    }
    if (insertResult?.error) await cleanupOrphan(slug, isEdit, audioFile)
    if (insertResult?.error?.code === '23505') throw duplicateSlugError(row.slug)
    saved = singleRowOrThrow(insertResult)
  }

  // Plain-text lyrics from the editor -> lyrics table (ta + en rows).
  // M3: a lyrics failure is REPORTED (lyricsOk/lyricsError on the
  // returned object) — the editor shows a warning and stays on the
  // form instead of navigating away as if everything succeeded.
  // Review fix (10 Dec 2026, H2): lyrics are written ONLY when the
  // caller asks (writeLyrics: the editor, when the lyrics fields
  // changed). Status-only saves (bulk publish/unpublish, row
  // unpublish) and metadata edits never touch the lyrics rows — they
  // used to replace synced timings with untimed lines, and to DELETE
  // the lyrics when the lyrics read had failed and came back empty.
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

  // P1-3: guest 5 s preview clip — only when this save uploaded new
  // audio (an edit without a new file keeps the stored clip). null =
  // not attempted; false = failed (the editor shows a warning line).
  let previewClipOk = null
  if (audioFile) previewClipOk = await createGuestPreviewClip(audioFile, saved)
  else if (saved.audio_128_url === `audio/${saved.slug}.mp3` || saved.audio_320_url === `audio/${saved.slug}.mp3`) {
    // Old tracks: backfill guest clip server-side, no re-upload needed.
    previewClipOk = await makePreviewClipOnServer(saved.slug, saved.id)
  }

  await invalidateAfterWrite(slug)
  // Item #14: audit the save. Best-effort: logAdminAction never
  // throws, and the log is fired after the write succeeded, so it can
  // never fail the save.
  // Review fix (10 Dec 2026, M8): 'track.publish' only when the
  // status actually CHANGES to published (a genre edit of a published
  // track is a 'track.update'); an unpublish (published -> other) is
  // logged as 'track.update' with event 'unpublish' + the previous
  // status (the 012/020 CHECK has no 'track.unpublish' action, and
  // an unknown action would be rejected and the entry lost).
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
  // Anything after the audio upload can fail (cover upload, duration
  // probe, DB insert). Remove the just-uploaded audio then, or the
  // free-tier bucket slowly fills with files no track points at. The
  // server refuses when a track already references the object.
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
      // A brand-new row: writing its lyrics can never destroy stored
      // lyrics, so the submit path keeps saving them (H2).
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
export const REVIEW_NOTE_MAX = 500

export async function reviewTrack(dbId, decision, { note = '', reviewerId = null } = {}) {
  // Bounded + trimmed: the note is shown to the artist and copied into the audit log.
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
    if (moved?.provider === 'tigris') {
      newAudio = moved.path || dest
      movedPreviewOk = moved.previewClipOk === true
    } else if (moved?.provider === 'supabase') {
      const { error } = await supabase.storage.from('audio').move(audioPath, dest)
      if (error) {
        // M3: a retry after a move that landed but whose row update
        // failed — source gone, destination present: finish the
        // approval instead of failing forever. Anything else (or an
        // unknown listing) keeps failing loudly.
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
  // P1-3: guest preview clip now cut server-side (make-preview). The submission audio is
  // not available in the admin's browser (it lives in the private
  // bucket and get-audio-url never mints a draft/pending track), so
  // the clip cannot be made client-side and is skipped: the
  // approved track keeps no guest preview until the admin re-uploads
  // the MP3 in the track editor (which cuts and stores the clip).
  return { dbId, decision, audioMoved: Boolean(newAudio), previewClipOk }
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
  // Review fix (10 Dec 2026, M1): synced lines are paired by INDEX
  // (shapeLyricsRows reads enLines[i] next to taLines[i]), so both
  // rows keep every line, with text '' where a language is empty.
  // Only lines empty in BOTH languages are dropped. Filtering each
  // row on its own shifted every later translation by one line.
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

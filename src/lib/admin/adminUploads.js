// Admin storage uploads — file validation + audio/cover upload.
// Audio uploads go to private Tigris through short-lived, exact-key
// signed PUT URLs minted by get-audio-url after server-side role
// checks. Covers remain in Supabase. If Tigris is not configured yet,
// the Edge Function explicitly returns provider="supabase" for the
// migration fallback; once configured, upload failures never silently
// fall back to Supabase Storage.

import { config, stripTrailingSlashes } from '../config.js'
import { supabase } from '../supabase.js'
import { UPLOAD_TIMEOUT_MS, withTimeout } from './adminDb.js'
import { MAX_PREVIEW_BYTES } from './previewClip.js'

function extOf(file) {
  const name = String(file?.name || '')
  const ext = name.split('.').pop()?.toLowerCase() || ''
  return /^[a-z0-9]{2,5}$/.test(ext) ? ext : 'jpg'
}

/** Read an audio file's duration in the browser (null on failure). */
export function getAudioDurationSec(file) {
  return new Promise((resolve) => {
    if (!file) return resolve(null)
    try {
      const url = URL.createObjectURL(file)
      const audio = new Audio()
      const done = (value) => {
        URL.revokeObjectURL(url)
        resolve(value)
      }
      const timer = setTimeout(() => done(null), 8000)
      audio.onloadedmetadata = () => {
        clearTimeout(timer)
        done(Number.isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.duration) : null)
      }
      audio.onerror = () => {
        clearTimeout(timer)
        done(null)
      }
      audio.src = url
    } catch {
      resolve(null)
    }
  })
}

const MAX_AUDIO_BYTES = 25 * 1024 * 1024 // 25 MB
const MAX_COVER_BYTES = 10 * 1024 * 1024 // 10 MB

function fileError(code, message) {
  const err = new Error(message)
  err.code = code
  return err
}

/** L6: validate an audio file BEFORE any upload. Throws on bad type/size. */
export function validateAudioFile(file) {
  if (!file) throw fileError('invalid-type', 'Please choose an audio file (MP3).')
  const name = String(file.name || '').toLowerCase()
  const isAudio =
    String(file.type || '').startsWith('audio/') ||
    /\.(mp3|m4a|wav|ogg|flac)$/.test(name)
  if (!isAudio) throw fileError('invalid-type', 'Please choose an audio file (MP3).')
  if (file.size > MAX_AUDIO_BYTES) {
    const err = fileError('too-big', `File is too large (max ${MAX_AUDIO_BYTES / (1024 * 1024)} MB).`)
    err.maxLabel = `${MAX_AUDIO_BYTES / (1024 * 1024)} MB`
    throw err
  }
  return file
}

/** L6: validate a cover image BEFORE any upload. Throws on bad type/size. */
export function validateCoverFile(file) {
  if (!file) throw fileError('invalid-type', 'Please choose an image file.')
  const name = String(file.name || '').toLowerCase()
  // SECURITY FIX: 'image/*' let SVG through — SVG can carry script
  // and is served from the public covers bucket. Raster formats only.
  const type = String(file.type || '').toLowerCase()
  const isImage =
    /^image\/(jpeg|png|webp|gif)$/.test(type) &&
    /\.(jpe?g|png|webp|gif)$/.test(name)
  if (!isImage) throw fileError('invalid-type', 'Please choose an image file.')
  if (file.size > MAX_COVER_BYTES) {
    const err = fileError('too-big', `File is too large (max ${MAX_COVER_BYTES / (1024 * 1024)} MB).`)
    err.maxLabel = `${MAX_COVER_BYTES / (1024 * 1024)} MB`
    throw err
  }
  return file
}

/**
 * M1: downscale a cover to max 800px wide WebP via canvas, so the
 * stored cover IS the small variant (cards/player never download a
 * 3000px original). Returns the downscaled File, or null when
 * conversion is unavailable/fails — the caller then uploads the
 * original instead of failing the save.
 */
async function downscaleCoverToWebP(file, maxPx = 800) {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') return null
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, maxPx / bitmap.width)
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(bitmap, 0, 0, width, height)
    if (typeof bitmap.close === 'function') bitmap.close()
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85))
    if (!blob) return null
    const base = String(file.name || 'cover').replace(/\.[^.]+$/, '') || 'cover'
    return new File([blob], `${base}.webp`, { type: 'image/webp' })
  } catch {
    return null
  }
}

function audioContentType(file) {
  const type = String(file?.type || '').toLowerCase().split(';')[0].trim()
  if (type.startsWith('audio/')) return type === 'audio/mp3' ? 'audio/mpeg' : type
  const name = String(file?.name || '').toLowerCase()
  if (name.endsWith('.m4a')) return 'audio/x-m4a'
  if (name.endsWith('.wav')) return 'audio/wav'
  if (name.endsWith('.ogg')) return 'audio/ogg'
  if (name.endsWith('.flac')) return 'audio/flac'
  return 'audio/mpeg'
}

function audioFunctionUrl() {
  if (!config.supabaseUrl) return ''
  return `${stripTrailingSlashes(config.supabaseUrl)}/functions/v1/get-audio-url`
}

async function audioFunctionRequest(body) {
  const url = audioFunctionUrl()
  if (!url || !supabase) throw new Error('Audio upload is not configured')
  const { data } = await supabase.auth.getSession()
  const accessToken = data?.session?.access_token
  if (!accessToken) throw new Error('Sign in to upload audio')
  const response = await withTimeout(
    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(body),
    }),
    UPLOAD_TIMEOUT_MS,
    'Audio upload authorization',
  )
  if (!response.ok) {
    const err = new Error(response.status === 409
      ? 'A track or leftover audio file with this title/slug already exists. Change the title, edit the existing track, or retry — a failed save now cleans up its orphan file.'
      : `Audio upload authorization failed (${response.status})`)
    err.code = response.status === 409 ? 'slug-in-use' : response.status === 403 ? 'storage-rls' : 'audio-upload-failed'
    err.status = response.status
    throw err
  }
  return response.json()
}

async function uploadAudioViaProxy(file, kind, slug, contentType, trackId = null) {
  const url = audioFunctionUrl()
  const { data } = await supabase.auth.getSession()
  const accessToken = data?.session?.access_token
  if (!url || !accessToken) throw new Error('Sign in to upload audio')
  const response = await withTimeout(
    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': contentType,
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${accessToken}`,
        'x-nandha-upload-kind': kind,
        'x-nandha-upload-slug': slug,
        'x-nandha-upload-size': String(file.size),
        // Edit flow only: names the track that owns audio/<slug>.mp3 so
        // the server's overwrite guard allows replacing its audio.
        ...(trackId ? { 'x-nandha-upload-track': trackId } : {}),
      },
      body: file,
    }),
    UPLOAD_TIMEOUT_MS,
    'Audio upload',
  )
  if (!response.ok) {
    const err = new Error(`Audio upload failed (${response.status})`)
    err.code = 'audio-upload-failed'
    throw err
  }
  return response.json()
}

async function uploadAudioToTigris(file, kind, slug, trackId = null) {
  const contentType = audioContentType(file)
  const grant = await audioFunctionRequest({
    action: 'upload-url',
    kind,
    slug,
    size: file.size,
    contentType,
    ...(trackId ? { trackId } : {}),
  })
  if (grant?.provider === 'supabase') return grant
  if (grant?.provider !== 'tigris' || !grant.url || !grant.path) {
    throw new Error('Audio upload authorization failed')
  }

  let directOk = false
  try {
    const response = await withTimeout(
      fetch(grant.url, {
        method: 'PUT',
        headers: { 'Content-Type': grant.contentType || contentType },
        body: file,
      }),
      UPLOAD_TIMEOUT_MS,
      'Audio upload',
    )
    directOk = response.ok
  } catch {
    directOk = false
  }

  if (!directOk) {
    // A missing/incorrect Tigris CORS rule must not send the file to
    // Supabase. The authenticated Edge proxy writes the same exact
    // Tigris key after repeating role/size/type checks server-side.
    const proxied = await uploadAudioViaProxy(file, kind, slug, contentType, trackId)
    if (proxied?.provider !== 'tigris' || proxied.path !== grant.path) {
      throw new Error('Audio upload failed')
    }
    return grant
  }

  const verified = await audioFunctionRequest({
    action: 'verify-upload',
    kind,
    slug,
    size: file.size,
    contentType,
  })
  if (verified?.ok !== true || verified.path !== grant.path) {
    throw new Error('Audio upload verification failed')
  }
  return grant
}

/**
 * Ask the Edge Function to move an approved submission inside Tigris.
 * Returns { provider, path }; provider="supabase" means the caller
 * must use the legacy Supabase Storage move during migration.
 */
export async function makePreviewClipOnServer(slug, trackId) {
  try { const r = await audioFunctionRequest({ action: 'make-preview', slug, trackId }); return r?.previewClipOk === true } catch { return false }
}
export async function deleteOrphanAudio(slug) {
  try { const r = await audioFunctionRequest({ action: 'delete-orphan', slug }); return r?.ok === true } catch { return false }
}
/**
 * Failed-submit cleanup: remove the caller's own unreferenced
 * audio/submissions/<uid>/<slug>.mp3. The server derives the key from
 * the verified JWT and refuses (409) when a track row references it,
 * so this can never delete a pending submission. When the server says
 * the legacy Supabase bucket still serves it, remove it there.
 * Best-effort: resolves true/false, never throws.
 */
export async function deleteSubmissionOrphanAudio(slug, userId) {
  try {
    const r = await audioFunctionRequest({ action: 'delete-submission-orphan', slug })
    if (r?.provider === 'supabase' && userId) {
      const { error } = await supabase.storage.from('audio').remove([`audio/submissions/${userId}/${slug}.mp3`])
      return !error
    }
    return r?.ok === true
  } catch {
    return false
  }
}
export async function moveSubmissionAudio(trackId) {
  return audioFunctionRequest({ action: 'move-submission', trackId })
}

/**
 * Upload admin audio to private Tigris. Returns the object path.
 * `trackId` (optional): the DB id of the track being EDITED — the
 * server refuses to overwrite audio/<slug>.mp3 for anyone else.
 */
export async function uploadAudio(file, slug, trackId = null) {
  validateAudioFile(file)
  const grant = await uploadAudioToTigris(file, 'admin', slug, trackId)
  if (grant.provider === 'tigris') return grant.path
  const path = grant.path || `audio/${slug}.mp3`
  const { error } = await withTimeout(
    supabase.storage.from('audio').upload(path, file, {
      upsert: true,
      contentType: audioContentType(file),
    }),
    UPLOAD_TIMEOUT_MS,
    'Audio upload',
  )
  if (error) {
    if (/bucket not found/i.test(error.message || '')) {
      const err = new Error('Audio bucket not found')
      err.code = 'audio-bucket-missing'
      throw err
    }
    if (/row-level security/i.test(error.message || '')) {
      const err = new Error(error.message)
      err.code = 'storage-rls'
      throw err
    }
    throw error
  }
  return path
}

/**
 * P1-3 (10 Dec 2026): upload the guest 5 s preview clip (cut in the
 * browser by previewClip.makePreviewClip) to the SAME place
 * get-audio-url action "preview" reads it from:
 * - Tigris (primary): previews/<slug>-preview.mp3 via the "preview"
 *   upload kind — admin only, <= 1 MB, audio/mpeg, MP3 magic checked,
 *   and only for the existing track `trackId` whose slug is `slug`
 *   (so the clip is uploaded AFTER the row is saved). Direct signed
 *   PUT first, the authenticated Edge proxy if Tigris CORS blocks it.
 * - Supabase migration fallback (provider="supabase"): the public
 *   "previews" bucket, object <slug>-preview.mp3 — migration 011
 *   already lets an admin insert/update there (upsert overwrites the
 *   clip when the audio is replaced).
 * Returns the stored path; throws on failure (the caller treats a
 * failure as best-effort and never fails the track save).
 */
export async function uploadPreviewClip(blob, slug, trackId = null) {
  if (!blob || !(blob.size > 0)) throw fileError('invalid-type', 'No preview clip to upload')
  if (blob.size > MAX_PREVIEW_BYTES) throw fileError('too-big', 'Preview clip is too large')
  const grant = await uploadAudioToTigris(blob, 'preview', slug, trackId)
  if (grant.provider === 'tigris') return grant.path
  const name = `${slug}-preview.mp3`
  await uploadToStorage({
    bucket: 'previews',
    path: name,
    file: blob,
    upsert: true,
    contentType: 'audio/mpeg',
    label: 'Preview clip upload',
  })
  return `previews/${name}`
}

// Shared storage-upload plumbing (item 17 Sonar dedup, 29 Nov 2026):
// uploadCover / uploadSubmissionAudio / uploadSubmissionCover all
// went through the same withTimeout upload + RLS-error mapping.
// One helper, not one copy per upload function. Behaviour is
// unchanged: same bucket/path/file/options per call, same
// 'storage-rls' code on an RLS failure (H5), same throw-through
// for every other storage error.
async function uploadToStorage({ bucket, path, file, upsert, contentType, label }) {
  const { error } = await withTimeout(
    supabase.storage.from(bucket).upload(path, file, { upsert, contentType }),
    UPLOAD_TIMEOUT_MS,
    label,
  )
  if (error) {
    if (/row-level security/i.test(error.message || '')) {
      // H5: tag storage RLS so the UI never blames the admin role.
      const err = new Error(error.message)
      err.code = 'storage-rls'
      throw err
    }
    throw error
  }
}

// Cover uploads share one more step: the stored object's public URL.
async function uploadCoverFile({ bucket, path, uploadFile, label }) {
  await uploadToStorage({
    bucket,
    path,
    file: uploadFile,
    upsert: false,
    contentType: uploadFile.type || 'image/jpeg',
    label,
  })
  const { data } = supabase.storage.from(bucket).getPublicUrl(path)
  return data?.publicUrl || path
}

/**
 * Upload an image to the "covers" bucket. Returns the public URL.
 * Throws a 'covers-bucket' error when the bucket does not exist.
 * The file is downscaled to max 800px WebP first (M1); when that
 * fails the original is uploaded instead — never a failed save.
 */
export async function uploadCover(file, slug) {
  validateCoverFile(file)
  return uploadCoverWithSmallVariant(file, `covers/${slug}-${Date.now()}`)
}

/** 16 Dec 2026 free resize route: Cloudflare /cdn-cgi/image 404s on
 * pages.dev (no zone) and Supabase transforms 403 on free plan, so
 * the 400px card variant is made at upload time. When the 800px
 * WebP downscale succeeds the cover is stored as `<base>-v2.webp`
 * with a best-effort `<base>-v2-400.webp` sibling (smallCoverUrl in
 * coverUrl.js maps only the -v2 marker, so older covers without a
 * sibling are never requested). Sibling failure never fails the
 * save; downscale failure keeps the old behaviour (original file,
 * no marker, no sibling). */
async function uploadCoverWithSmallVariant(file, basePath) {
  const downscaled = await downscaleCoverToWebP(file)
  if (!downscaled) {
    const path = `${basePath}.${extOf(file)}`
    return uploadCoverFile({ bucket: 'covers', path, uploadFile: file, label: 'Cover upload' })
  }
  const url = await uploadCoverFile({
    bucket: 'covers',
    path: `${basePath}-v2.webp`,
    uploadFile: downscaled,
    label: 'Cover upload',
  })
  try {
    const small = await downscaleCoverToWebP(file, 400)
    if (small) {
      await uploadToStorage({
        bucket: 'covers',
        path: `${basePath}-v2-400.webp`,
        file: small,
        upsert: false,
        contentType: 'image/webp',
        label: 'Cover small variant upload',
      })
    }
  } catch { /* best-effort: cards fall back to the 800px cover */ }
  return url
}

/**
 * Artist submission audio upload to private Tigris. The Edge
 * Function derives the submissions/<uid>/ key from the verified JWT.
 */
export async function uploadSubmissionAudio(file, slug, userId) {
  validateAudioFile(file)
  if (!userId) throw new Error('Sign in to submit a track')
  const grant = await uploadAudioToTigris(file, 'submission', slug)
  if (grant.provider === 'tigris') return grant.path
  const path = grant.path || `audio/submissions/${userId}/${slug}.mp3`
  await uploadToStorage({
    bucket: 'audio',
    path,
    file,
    upsert: true,
    contentType: audioContentType(file),
    label: 'Audio upload',
  })
  return path
}

/**
 * Item 17: artist submission cover upload (same submissions/ prefix
 * in the public covers bucket; covers stay at this path after
 * approve — only audio must move for signed-URL playback).
 */
export async function uploadSubmissionCover(file, slug, userId) {
  validateCoverFile(file)
  if (!userId) throw new Error('Sign in to submit a track')
  return uploadCoverWithSmallVariant(file, `covers/submissions/${userId}/${slug}-${Date.now()}`)
}

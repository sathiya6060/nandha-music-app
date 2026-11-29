// Admin storage uploads — file validation + audio/cover upload.
// Split from supabaseAdmin.js (item #11, 29 Nov 2026):
// verbatim move, behaviour identical.

import { supabase } from '../supabase.js'
import { UPLOAD_TIMEOUT_MS, withTimeout } from './adminDb.js'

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
  const isImage =
    String(file.type || '').startsWith('image/') ||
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
async function downscaleCoverToWebP(file) {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') return null
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, 800 / bitmap.width)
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

/** Upload an mp3 to the private "audio" bucket. Returns the object path. */
export async function uploadAudio(file, slug) {
  validateAudioFile(file)
  const path = `audio/${slug}.mp3`
  const { error } = await withTimeout(
    supabase.storage
      .from('audio')
      .upload(path, file, { upsert: true, contentType: file.type || 'audio/mpeg' }),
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
      // H5: tag storage RLS so the UI never blames the admin role.
      const err = new Error(error.message)
      err.code = 'storage-rls'
      throw err
    }
    throw error
  }
  return path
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
  const uploadFile = (await downscaleCoverToWebP(file)) || file
  const path = `covers/${slug}-${Date.now()}.${extOf(uploadFile)}`
  return uploadCoverFile({ bucket: 'covers', path, uploadFile, label: 'Cover upload' })
}

/**
 * Item 17: artist submission audio upload. Artists may NOT write the
 * live `audio/<slug>.mp3` paths (admin-only storage policy) — a
 * submission goes under `audio/submissions/<uid>/<slug>.mp3` and the
 * admin move on approve relocates it, because get-audio-url only
 * mints for the exact stored audio/<file>.mp3 path.
 */
export async function uploadSubmissionAudio(file, slug, userId) {
  validateAudioFile(file)
  if (!userId) throw new Error('Sign in to submit a track')
  const path = `audio/submissions/${userId}/${slug}.mp3`
  await uploadToStorage({
    bucket: 'audio',
    path,
    file,
    upsert: true,
    contentType: file.type || 'audio/mpeg',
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
  const uploadFile = (await downscaleCoverToWebP(file)) || file
  const path = `covers/submissions/${userId}/${slug}-${Date.now()}.${extOf(uploadFile)}`
  return uploadCoverFile({ bucket: 'covers', path, uploadFile, label: 'Cover upload' })
}

// Nandha Music — short-lived signed audio URLs.
//
// Full songs and pre-cut 5-second guest previews live in the private
// Tigris bucket. The browser never receives a permanent audio URL or
// a storage secret: get-audio-url checks the published-track DB gate
// server-side, then signs only the exact object for that action.
// Guests can request action="preview" only; the server derives the
// preview key and cannot sign the full song on that path. Full-song
// mints require the signed-in user's JWT and keep the existing
// email/blocked/rate-limit/mint-log protections in the Edge Function.
//
// Honest limit: a signed URL visible in the browser can be copied
// until it expires, and playable audio can be captured. Short expiry,
// private objects, server authorization and no download affordance
// prevent permanent/public access, not every possible copy.
//
// The 1-second silent mp3 at /assets/vaazhvinil-orumurayenum.mp3 must
// stay in every build: it keeps the old public URL harmless.

import { config, audioUrl, stripTrailingSlashes } from './config.js'
import { supabase } from './supabase.js'
import { reportError } from './monitoring.js'
import { captureApiError } from './posthog.js'

const SIGNED_URL_TTL_MS_DEFAULT = 60_000
const PREVIEW_URL_TTL_MS_DEFAULT = 30_000
const REUSE_CUTOFF_MS = 10_000
export const SIGNED_URL_FETCH_TIMEOUT_MS = 15_000

// `${action}:${fileName}` -> { url, expiresAt }
const cache = new Map()
const pendingMints = new Map()
// SECURITY FIX (review): a mint still in flight at sign-out used to
// put its full-song URL back into the cache after it was cleared, so
// the next person to sign in could reuse it. Every clear bumps the
// generation; a late result from an older generation is discarded.
let generation = 0

function functionUrl() {
  if (!config.supabaseUrl) return ''
  return `${stripTrailingSlashes(config.supabaseUrl)}/functions/v1/get-audio-url`
}

export function fileNameOf(track) {
  const localPath = track?.audio128 || track?.audio320
  if (!localPath) return ''
  return String(localPath).split('/').filter(Boolean).pop() || ''
}

/**
 * True when stored audio is a private object path (bare file name or
 * `audio/<file>.mp3`), not a local /assets path or remote URL.
 */
export function isSignedTrack(track) {
  const localPath = track?.audio128 || track?.audio320
  if (!localPath || typeof localPath !== 'string') return false
  if (localPath.startsWith('/') || /^https?:\/\//i.test(localPath)) return false
  return true
}

function isLiveJwt(token) {
  try {
    const parts = String(token).split('.')
    if (parts.length !== 3) return false
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')))
    const expMs = payload.exp * 1000
    // Real Supabase access tokens live ~1 h; a far-future exp is a
    // seeded/fake session that will 401 — never speculatively mint.
    return Number.isFinite(payload.exp) && expMs > Date.now() + 60000 && expMs < Date.now() + 2 * 3600 * 1000
  } catch {
    return false
  }
}

async function getAccessToken() {
  if (!supabase) return null
  try {
    const { data } = await supabase.auth.getSession()
    return data?.session?.access_token || null
  } catch {
    return null
  }
}

async function requestSignedAudioUrl(action, fileName, accessToken) {
  const url = functionUrl()
  if (!url) throw new Error('supabase_not_configured')
  const cacheKey = `${action}:${fileName}`
  const cached = cache.get(cacheKey)
  if (cached && Date.now() < cached.expiresAt - REUSE_CUTOFF_MS) {
    return cached.url
  }

  const gen = generation
  const controller = new AbortController()
  let timeoutId
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort()
      reject(new Error('signed_url_timeout'))
    }, SIGNED_URL_FETCH_TIMEOUT_MS)
  })
  let res
  let data
  try {
    const fetchPromise = fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ action, track: fileName }),
      signal: controller.signal,
    })
    fetchPromise.catch(() => {})
    res = await Promise.race([fetchPromise, timeoutPromise])
    if (res.ok) {
      // Review note: the body is read under the SAME timeout — a
      // response whose body stalls used to hang the spinner forever
      // (the timer was cleared as soon as the headers arrived).
      const bodyPromise = Promise.resolve().then(() => res.json())
      bodyPromise.catch(() => {})
      data = await Promise.race([bodyPromise, timeoutPromise])
    }
  } finally {
    clearTimeout(timeoutId)
  }
  if (!res.ok) {
    captureApiError('get-audio-url', res.status, action)
    const err = new Error(`signed_url_failed_${res.status}`)
    err.status = res.status
    throw err
  }
  if (!data?.url) throw new Error('signed_url_empty')
  const fallbackTtl =
    action === 'preview' ? PREVIEW_URL_TTL_MS_DEFAULT : SIGNED_URL_TTL_MS_DEFAULT
  const ttlMs =
    Number.isFinite(data.expiresIn) && data.expiresIn > 0
      ? data.expiresIn * 1000
      : fallbackTtl
  if (gen !== generation) throw new Error('signed_url_stale')
  cache.set(cacheKey, { url: data.url, expiresAt: Date.now() + ttlMs })
  return data.url
}

async function mintSignedAudioUrl(action, fileName, accessToken) {
  const cacheKey = `${action}:${fileName}`
  const pending = pendingMints.get(cacheKey)
  if (pending) return pending
  const request = requestSignedAudioUrl(action, fileName, accessToken)
  pendingMints.set(cacheKey, request)
  try {
    return await request
  } finally {
    if (pendingMints.get(cacheKey) === request) pendingMints.delete(cacheKey)
  }
}

/** Drop cached full/preview URLs for one file after a media error. */
export function dropSignedAudioUrl(fileName) {
  cache.delete(`full:${fileName}`)
  cache.delete(`preview:${fileName}`)
  pendingMints.delete(`full:${fileName}`)
  pendingMints.delete(`preview:${fileName}`)
  // Legacy cache key from before action-scoped caching.
  cache.delete(fileName)
}

/** Drop every cached signed URL (stop: no track keeps a live URL). */
export function dropAllSignedAudioUrls() {
  generation += 1
  cache.clear()
  pendingMints.clear()
}

/**
 * Resolve the playable URL for a track.
 *
 * Guest + signed track -> short-lived signed 5-second preview.
 * Signed-in + signed track -> short-lived signed full song.
 * Local/remote non-signed track -> existing synchronous audioUrl().
 */
export async function resolvePlayableUrl(track) {
  if (!track) return null
  if (!isSignedTrack(track)) return audioUrl(track)

  const accessToken = await getAccessToken()
  const fileName = fileNameOf(track)
  try {
    if (!accessToken) {
      // The publishable anon key passes the Edge gateway only; the
      // server still restricts this call to the preview object.
      return await mintSignedAudioUrl(
        'preview',
        fileName,
        config.supabaseAnonKey,
      )
    }
    return await mintSignedAudioUrl('full', fileName, accessToken)
  } catch (err) {
    if (!config.supabaseUrl) return audioUrl(track)
    reportError(err, {
      source: 'signedAudio',
      table: 'storage',
      op: accessToken ? 'signed_url_mint' : 'preview_url_mint',
    })
    return null
  }
}

/** Warm the mint cache so a click plays without the mint round-trip.
 * Deduped by mintSignedAudioUrl; failures are silent (click retries). */
export async function prefetchPlayableUrl(track) {
  if (!track || !isSignedTrack(track)) return null
  // Signed-in full-song prefetch (16 Dec 2026): skipping it made every
  // signed-in click pay the whole mint round-trip (Song of the Day
  // >10 s Loading live). The old guest-only rule existed because a
  // stale/seeded token 401s and breaks the zero-console gate in the
  // OFFLINE E2E — so signed-in prefetch runs only while online, where
  // the session token is real. Offline, click still resolves (pinned
  // cache / error path) exactly as before.
  const token = await getAccessToken()
  if (token && typeof navigator !== 'undefined' && navigator.onLine === false) return null
  // Only a real, unexpired JWT may speculatively mint: a seeded/stale
  // token (offline E2E) 401s in the console and breaks the zero-error
  // gate. A click still mints on demand exactly as before.
  if (token && !isLiveJwt(token)) return null
  return resolvePlayableUrl(track).catch(() => null)
}

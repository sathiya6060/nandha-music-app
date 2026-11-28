// Nandha Music — short-lived signed audio URLs (Spotify-like protection).
//
// The real track lives in a PRIVATE Supabase Storage bucket. The browser
// never sees a permanent audio URL: the player asks the get-audio-url
// Edge Function for a signed URL (300 s expiry) when playback starts, and
// refetches once if the URL expires mid-play.
//
// L3 (26 Nov 2026): the 1-second SILENT mp3 at /assets/vaazhvinil-
// orumurayenum.mp3 IS still in the Pages bundle — deliberately. The old
// public URL for that path used to serve the full song (cached at the
// edge for 7 days); the silent file is what keeps that URL harmless.
// Do NOT delete it in future builds — removing it would let the stale
// edge cache serve the song again.
//
// The anon key sent here is the public publishable key (safe in the
// client by design) — it only passes the Edge Function's JWT check.
// No secret ever leaves the server.

import { config, audioUrl, stripTrailingSlashes } from './config.js'

// The real tracks' audio lives in the PRIVATE Supabase Storage bucket
// and is served signed, never public. Which tracks are signed is NOT
// a client-side list any more (28 Nov 2026, C1/H26): any track whose
// stored audio path is a Storage path (a bare file name, or the
// `audio/<file>.mp3` form the admin upload writes) resolves through
// the get-audio-url Edge Function, which checks the DB (track exists
// AND status='published') before minting. A local /assets path (the
// 1-second silent mp3 fallback) or an http(s) URL is NOT signed — it
// plays as-is via audioUrl(). A new track therefore plays with no
// client or function allowlist change.

const SIGNED_URL_TTL_MS = 300_000
// Reuse a cached URL until 60 s before expiry, so a play/pause or a
// quality switch inside one session does not mint a fresh URL each time.
const REUSE_CUTOFF_MS = 60_000

// A mint that never answers must not hang the player forever (28 Nov
// 2026: the first Play click looked dead for ~10s while the mint was
// in flight, with no feedback at all). Bound the Edge Function call —
// on timeout the request is aborted and resolvePlayableUrl returns
// null, so the player clears its loading state with the "Could not
// play" notice instead of spinning forever. 15s is generous: a cold
// mint measures ~2.3s, a warm one ~1.6s.
export const SIGNED_URL_FETCH_TIMEOUT_MS = 15_000

// fileName -> { url, fetchedAt }
const cache = new Map()

function functionUrl() {
  if (!config.supabaseUrl) return ''
  return `${stripTrailingSlashes(config.supabaseUrl)}/functions/v1/get-audio-url`
}

export function fileNameOf(track, quality = '128') {
  const localPath = quality === '320' ? track?.audio320 : track?.audio128
  if (!localPath) return ''
  return String(localPath).split('/').filter(Boolean).pop() || ''
}

/**
 * True when this track's audio must come from a signed URL: the stored
 * path is a Storage path (bare file name or `audio/<file>.mp3`), not
 * a local /assets path and not a remote http(s) URL.
 */
export function isSignedTrack(track, quality = '128') {
  const localPath = quality === '320' ? track?.audio320 : track?.audio128
  if (!localPath || typeof localPath !== 'string') return false
  if (localPath.startsWith('/') || /^https?:\/\//i.test(localPath)) return false
  return true
}

/** Mint (or reuse a still-fresh) signed URL for a file name. */
async function getSignedAudioUrl(fileName) {
  const url = functionUrl()
  if (!url) throw new Error('supabase_not_configured')
  const cached = cache.get(fileName)
  if (
    cached &&
    Date.now() - cached.fetchedAt < SIGNED_URL_TTL_MS - REUSE_CUTOFF_MS
  ) {
    return cached.url
  }
  // Race the fetch against the timeout (not just an AbortSignal):
  // a hung request must settle the race even if the underlying
  // fetch ignores the abort signal.
  const controller = new AbortController()
  let timeoutId
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort()
      reject(new Error('signed_url_timeout'))
    }, SIGNED_URL_FETCH_TIMEOUT_MS)
  })
  let res
  try {
    const fetchPromise = fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${config.supabaseAnonKey}`,
      },
      body: JSON.stringify({ track: fileName }),
      signal: controller.signal,
    })
    // A late abort rejection (after the timeout already won the
    // race) must not surface as an unhandled rejection.
    fetchPromise.catch(() => {})
    res = await Promise.race([fetchPromise, timeoutPromise])
  } finally {
    clearTimeout(timeoutId)
  }
  if (!res.ok) {
    const err = new Error(`signed_url_failed_${res.status}`)
    err.status = res.status
    throw err
  }
  const data = await res.json()
  if (!data?.url) throw new Error('signed_url_empty')
  cache.set(fileName, { url: data.url, fetchedAt: Date.now() })
  return data.url
}

/** Drop a cached signed URL (after an expiry error, so the next fetch mints fresh). */
export function dropSignedAudioUrl(fileName) {
  cache.delete(fileName)
}

/** Drop every cached signed URL (stop: no track keeps a live URL). */
export function dropAllSignedAudioUrls() {
  cache.clear()
}

/**
 * Resolve the playable URL for a track. Async: the signed track is
 * fetched from the Edge Function; every other track falls back to the
 * synchronous audioUrl() (local file / R2). Returns null when the signed
 * URL cannot be minted — callers show "could not play" instead of
 * pointing the player at a dead link.
 *
 * NOTE: audioUrl() itself stays synchronous (it cannot await a network
 * fetch) — the player resolves through this function instead.
 */
export async function resolvePlayableUrl(track, quality = '128') {
  if (!track) return null
  if (isSignedTrack(track, quality)) {
    try {
      return await getSignedAudioUrl(fileNameOf(track, quality))
    } catch {
      // No Supabase configured: the signed file name is
      // also the local 1s silent mp3 at /assets/… — play that file
      // instead of failing with an empty src. The file is silence, so
      // nothing protected is exposed; production always has Supabase
      // configured, so this branch never runs there and the signed
      // path stays mandatory.
      if (!config.supabaseUrl) return audioUrl(track, quality)
      return null
    }
  }
  return audioUrl(track, quality)
}

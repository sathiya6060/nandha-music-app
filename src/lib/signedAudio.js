// Nandha Music — short-lived signed audio URLs (Spotify-like protection).
//
// The real track lives in a PRIVATE Supabase Storage bucket. The browser
// never sees a permanent audio URL: the player asks the get-audio-url
// Edge Function for a signed URL (90 s expiry, Task 3 — was 300 s)
// when playback starts, and refetches once if the URL expires mid-play.
//
// Task 3 (30 Nov 2026): the 320 kbps quality option is REMOVED — it
// was a placebo (audit C-L1): audio128 and audio320 hold the same
// file on every live track. Every helper here now resolves the 128
// path only (audio320 survives as a legacy fallback when a track has
// no audio128). The signed-URL cache TTL is no longer hardcoded: it
// reads the `expiresIn` the Edge Function returns, so a server-side
// expiry change cannot silently desync the client cache.
//
// GUESTS NEVER MINT (PR #20, 29 Nov 2026): a guest plays the pre-cut
// 5 s preview clip from the PUBLIC `previews` storage bucket
// (`<audio-basename>-preview.mp3`, migration 011) — no Edge Function
// call at all. The full-song mint now requires a verified user JWT:
// get-audio-url returns 401 for the anon key, so the mint below sends
// the signed-in user's session token (never the anon key). The old
// tiered expiry (anon 60 s / authed 300 s) is gone — anonymous
// re-minting harvested full songs (C2).
//
// L3 (26 Nov 2026): the 1-second SILENT mp3 at /assets/vaazhvinil-
// orumurayenum.mp3 IS still in the Pages bundle — deliberately. The old
// public URL for that path used to serve the full song (cached at the
// edge for 7 days); the silent file is what keeps that URL harmless.
// Do NOT delete it in future builds — removing it would let the stale
// edge cache serve the song again.
//
// The anon key sent as `apikey` is the public publishable key (safe in
// the client by design) — it only identifies the project to the Edge
// Function; it grants no storage access and no mint. No secret ever
// leaves the server.

import { config, audioUrl, stripTrailingSlashes } from './config.js'
import { supabase } from './supabase.js'
import { reportError } from './monitoring.js'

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

const SIGNED_URL_TTL_MS_DEFAULT = 90_000
// Reuse a cached URL until 30 s before expiry, so a play/pause inside
// one session does not mint a fresh URL each time. With the 90 s
// server expiry the reuse window is 60 s; the value is derived from
// the server's `expiresIn` when the mint returns one (see below).
const REUSE_CUTOFF_MS = 30_000

// A mint that never answers must not hang the player forever (28 Nov
// 2026: the first Play click looked dead for ~10s while the mint was
// in flight, with no feedback at all). Bound the Edge Function call —
// on timeout the request is aborted and resolvePlayableUrl returns
// null, so the player clears its loading state with the "Could not
// play" notice instead of spinning forever. 15s is generous: a cold
// mint measures ~2.3s, a warm one ~1.6s.
export const SIGNED_URL_FETCH_TIMEOUT_MS = 15_000

// fileName -> { url, expiresAt }
const cache = new Map()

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
 * True when this track's audio must come from a signed URL: the stored
 * path is a Storage path (bare file name or `audio/<file>.mp3`), not
 * a local /assets path and not a remote http(s) URL.
 */
export function isSignedTrack(track) {
  const localPath = track?.audio128 || track?.audio320
  if (!localPath || typeof localPath !== 'string') return false
  if (localPath.startsWith('/') || /^https?:\/\//i.test(localPath)) return false
  return true
}

/**
 * The pre-cut 5 s preview file for a track, in the public `previews`
 * bucket (migration 011): the audio file name with `-preview` before
 * `.mp3` (e.g. `malaiyoram-veesiya-kaatre.mp3` ->
 * `malaiyoram-veesiya-kaatre-preview.mp3`). '' when the track has no
 * audio file name.
 */
export function previewFileNameOf(track) {
  const file = fileNameOf(track)
  if (!file) return ''
  return file.replace(/\.mp3$/i, '-preview.mp3')
}

/**
 * Public URL of the pre-cut 5 s preview clip for a track, or null
 * when there is no preview file (or no Supabase configured). The
 * `previews` bucket is public-read, so guests fetch this with no
 * mint and no auth — exactly the window the guest gate allows.
 */
export function previewUrl(track) {
  const file = previewFileNameOf(track)
  if (!file || !config.supabaseUrl) return null
  return `${stripTrailingSlashes(config.supabaseUrl)}/storage/v1/object/public/previews/${file}`
}

/**
 * The signed-in user's session access token, or null for a guest
 * (no session, or Supabase not configured). The token is read from
 * the Supabase client's stored session — a local read, no network
 * unless the token needs refreshing.
 */
async function getAccessToken() {
  if (!supabase) return null
  try {
    const { data } = await supabase.auth.getSession()
    return data?.session?.access_token || null
  } catch {
    return null
  }
}

/** Mint (or reuse a still-fresh) signed URL for a file name. The
 *  caller's verified user JWT goes in Authorization — the anon key
 *  no longer mints (PR #20: get-audio-url returns 401 for it).
 *  The cache TTL comes from the mint response's `expiresIn`
 *  (seconds); a response without one falls back to the 90 s default
 *  so the client never reuses a URL past the server's expiry. */
async function getSignedAudioUrl(fileName, accessToken) {
  const url = functionUrl()
  if (!url) throw new Error('supabase_not_configured')
  const cached = cache.get(fileName)
  if (cached && Date.now() < cached.expiresAt - REUSE_CUTOFF_MS) {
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
        Authorization: `Bearer ${accessToken}`,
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
  const ttlMs =
    Number.isFinite(data.expiresIn) && data.expiresIn > 0
      ? data.expiresIn * 1000
      : SIGNED_URL_TTL_MS_DEFAULT
  cache.set(fileName, { url: data.url, expiresAt: Date.now() + ttlMs })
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
 * synchronous audioUrl() (local file / R2). Returns null when no URL
 * can be resolved — callers show "could not play" instead of
 * pointing the player at a dead link.
 *
 * PR #20: guests NEVER mint. A guest playing a signed track gets the
 * public pre-cut 5 s preview clip (previewUrl); a signed-in listener
 * mints the full song with their session JWT. A guest playing a
 * non-signed track (local /assets file, remote URL) plays it directly
 * as before — those are not protected content.
 *
 * NOTE: audioUrl() itself stays synchronous (it cannot await a network
 * fetch) — the player resolves through this function instead.
 */
export async function resolvePlayableUrl(track) {
  if (!track) return null
  const accessToken = await getAccessToken()
  if (!accessToken) {
    // Guest: no mint, ever. Signed tracks play their public preview
    // clip; anything else plays directly as before.
    if (isSignedTrack(track)) {
      const preview = previewUrl(track)
      if (preview) return preview
      // No Supabase configured: the signed file name is also the
      // local 1s silent mp3 at /assets/… — play that file instead
      // of failing with an empty src (see the note at the top).
      if (!config.supabaseUrl) return audioUrl(track)
      return null
    }
    return audioUrl(track)
  }
  if (isSignedTrack(track)) {
    try {
      return await getSignedAudioUrl(fileNameOf(track), accessToken)
    } catch (err) {
      // No Supabase configured: the signed file name is
      // also the local 1s silent mp3 at /assets/… — play that file
      // instead of failing with an empty src. The file is silence, so
      // nothing protected is exposed; production always has Supabase
      // configured, so this branch never runs there and the signed
      // path stays mandatory.
      if (!config.supabaseUrl) return audioUrl(track)
      // Item #4: a mint failure with Supabase configured is a real
      // outage signal (edge function / storage) — report it tagged.
      reportError(err, { source: 'signedAudio', table: 'storage', op: 'signed_url_mint' })
      return null
    }
  }
  return audioUrl(track)
}

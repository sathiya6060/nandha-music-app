// Nandha Music — encrypted HLS playback (AES-128), v1.2.22.
//
// Protected tracks are stored as AES-128 encrypted 6 s segments. The
// `hls-manifest` action of get-audio-url returns the playlist with
// short-lived presigned segment URLs plus the track key (base64) for
// signed-in listeners. hls.js is loaded lazily (own chunk) so guests and
// non-protected tracks never download it.
//
// Honest limit: the key reaches the browser, so this stops casual
// "Save as" / bulk downloading of a single mp3 file; it is not DRM and
// cannot stop recording of playback.
//
// Returns null (caller falls back to the signed-MP3 path) when the track
// has no HLS copy (404), hls.js is unsupported, or anything fails. A
// negative cache avoids re-asking for tracks without an HLS copy.
import { config, stripTrailingSlashes } from './config.js'
import { supabase } from './supabase.js'
import { reportError } from './monitoring.js'

export const HLS_KEY_PLACEHOLDER = 'hls-key://track'
const NO_HLS_TTL_MS = 10 * 60_000
const FETCH_TIMEOUT_MS = 8_000 // < engine 12s HLS race: a late manifest must never hijack MP3
const noHls = new Map() // fileName -> expiry ms

export function b64ToBytes(b64) {
  const bin = atob(String(b64))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
  return out
}

/** Pure: swap the key placeholder for the supplied (blob) key URL. */
export function withKeyUri(playlist, keyUrl) {
  return String(playlist).split(`URI="${HLS_KEY_PLACEHOLDER}"`).join(`URI="${keyUrl}"`)
}

/** Pure: total EXTINF seconds declared by a playlist (0 when none). */
export function playlistDurationSec(playlist) {
  let total = 0
  for (const match of String(playlist).matchAll(/^#EXTINF:([0-9]+(?:\.[0-9]+)?)/gm)) {
    total += Number.parseFloat(match[1]) || 0
  }
  return total
}

/**
 * Pure: a protected track's playlist must be a complete VOD whose
 * declared duration matches the catalog track. Synthetic run #57
 * (27 Dec 2026) attached HLS whose audio.duration stayed finite
 * <=30 s for a 224 s track while mint + srcKind passed; a truncated
 * or windowed playlist must never win over the signed-MP3 fallback.
 * Tolerance is two 6 s segments for encoder rounding at the tail.
 */
export function isCompleteVodPlaylist(playlist, expectedDurationSec) {
  const text = String(playlist)
  if (!text.includes('#EXT-X-ENDLIST')) return false
  const total = playlistDurationSec(text)
  if (!(total > 30)) return false
  if (Number.isFinite(expectedDurationSec) && expectedDurationSec > 30) {
    return total >= expectedDurationSec - 12
  }
  return true
}

export function markNoHls(fileName, now = Date.now()) {
  noHls.set(fileName, now + NO_HLS_TTL_MS)
}
export function isKnownNoHls(fileName, now = Date.now()) {
  const until = noHls.get(fileName)
  if (!until) return false
  if (now >= until) { noHls.delete(fileName); return false }
  return true
}
export function resetHlsState() { noHls.clear() }

async function fetchManifest(fileName, accessToken) {
  if (!config.supabaseUrl) return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetch(
      `${stripTrailingSlashes(config.supabaseUrl)}/functions/v1/get-audio-url`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: config.supabaseAnonKey,
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ action: 'hls-manifest', track: fileName }),
        signal: controller.signal,
      },
    )
    if (res.status === 404) { markNoHls(fileName); return null }
    if (!res.ok) return null
    const data = await res.json()
    if (!data?.manifest || !data?.key) return null
    return data
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Attach encrypted HLS playback to `audio`. Resolves to a handle
 * `{ destroy() }` once the stream is attached, or null to fall back.
 */
// v1.2.28: resolve only once the first fragment is buffered, so the
// engine does not call play() against an empty MSE buffer (which stalls
// or rejects and only then falls back). A fatal error before the first
// fragment resolves false for an immediate MP3 fallback; a fatal error
// after it is reported through onFatal exactly once.
export function waitForFirstFragment(hls, Events, onFatal, timeoutMs = 10_000) {
  return new Promise((resolve) => {
    let settled = false
    let fatalHandled = false
    // Deadline < engine 12s race: HLS detaches before MP3 fallback
    // starts, so a late destroy can never reset the MP3 src (#51).
    const timer = setTimeout(() => { if (!settled) { settled = true; resolve(false) } }, timeoutMs)
    hls.on(Events.FRAG_BUFFERED, () => {
      if (settled) return
      settled = true; clearTimeout(timer)
      resolve(true)
    })
    hls.on(Events.ERROR, (_evt, err) => {
      if (!err?.fatal || fatalHandled) return
      fatalHandled = true
      if (!settled) {
        settled = true; clearTimeout(timer)
        resolve(false)
        return
      }
      if (typeof onFatal === 'function') onFatal(err)
    })
  })
}

export async function attachHls(audio, fileName, { onFatal, expectedDurationSec, shouldAttach } = {}) {
  if (!audio || !fileName || !supabase) return null
  if (isKnownNoHls(fileName)) return null
  let token = null
  try {
    token = (await supabase.auth.getSession())?.data?.session?.access_token || null
  } catch { token = null }
  if (!token) return null // guests only ever get the 5 s preview

  try {
    const { default: Hls } = await import('hls.js')
    if (!Hls.isSupported()) return null
    const data = await fetchManifest(fileName, token)
    if (!data) return null
    // Late-hijack guard (synthetic #51): if the engine's 12s race
    // already fell back to MP3, never attachMedia over it.
    if (typeof shouldAttach === 'function' && !shouldAttach()) return null
    if (!isCompleteVodPlaylist(data.manifest, expectedDurationSec)) {
      // Truncated/windowed playlist: signed-MP3 fallback plays the
      // full song instead of a <=30 s HLS window (synthetic #57).
      reportError(new Error('hls_playlist_incomplete'), {
        source: 'hlsPlayback',
        op: 'playlist-duration',
      })
      markNoHls(fileName)
      return null
    }
    const keyUrl = URL.createObjectURL(new Blob([b64ToBytes(data.key)]))
    const listUrl = URL.createObjectURL(
      new Blob([withKeyUri(data.manifest, keyUrl)], { type: 'application/vnd.apple.mpegurl' }),
    )
    // enableWorker:false — the CSP has no blob: workers; the audio-only
    // transmux is light.
    const hls = new Hls({ enableWorker: false, lowLatencyMode: false })
    const cleanup = () => {
      URL.revokeObjectURL(keyUrl)
      URL.revokeObjectURL(listUrl)
    }
    const firstFragment = waitForFirstFragment(hls, Hls.Events, (err) => {
      reportError(new Error('hls_fatal_' + err.type), { source: 'hlsPlayback', op: err.details || 'fatal' })
      markNoHls(fileName)
      if (typeof onFatal === 'function') onFatal()
    })
    if (typeof shouldAttach === 'function' && !shouldAttach()) { cleanup(); return null }
    hls.loadSource(listUrl)
    hls.attachMedia(audio)
    if (!(await firstFragment)) {
      markNoHls(fileName)
      try { hls.destroy() } finally { cleanup() }
      return null
    }
    return { destroy() { try { hls.destroy() } finally { cleanup() } } }
  } catch (err) {
    reportError(err, { source: 'hlsPlayback', op: 'attach' })
    return null
  }
}

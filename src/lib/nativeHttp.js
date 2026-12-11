// Native (Capacitor) HTTP for Edge Function calls.
//
// ROOT CAUSE of "APK-la song play aagala" (11 Dec 2026): the Capacitor
// WebView origin is https://localhost, which is NOT in the Edge
// Functions' CORS allowlist (production web origin only). The browser
// preflight for get-audio-url therefore returns no
// Access-Control-Allow-Origin, the signed-URL mint fetch is blocked,
// resolvePlayableUrl() returns null and no song ever plays in the APK
// (verified live: OPTIONS with Origin https://localhost -> no ACAO).
//
// Fix: on native, send Edge Function POSTs through CapacitorHttp,
// which runs in native code and is not subject to WebView CORS. The
// server-side gates (JWT, published-track check, rate limits) are
// unchanged — only the transport differs. Web keeps plain fetch.
import { isNative } from './nativePlayback.js'

/**
 * POST JSON. Returns { status, data } where data is parsed JSON or null.
 * Throws only on transport failure (same contract callers already handle).
 */
export async function postJson(url, headers, body, signal) {
  if (isNative()) {
    const { CapacitorHttp } = await import('@capacitor/core')
    const res = await CapacitorHttp.post({
      url,
      headers,
      data: body,
      responseType: 'json',
      connectTimeout: 15000,
      readTimeout: 15000,
    })
    return { status: res.status, data: res.data ?? null }
  }
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  })
  let data = null
  try { data = await res.json() } catch { data = null }
  return { status: res.status ?? (res.ok ? 200 : 500), data }
}

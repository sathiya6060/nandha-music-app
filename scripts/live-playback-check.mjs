#!/usr/bin/env node
// Live playback check (v1.2.29): proves the real click-to-play backend path
// after a deploy — catalog read -> get-audio-url mint -> first audio bytes —
// and that it finishes inside the budget (owner rule: click-to-play < 1.5 s).
// Guest-only and read-only: anon key, no sign-in, no writes, no secrets
// printed. Config via env only: SUPABASE_URL, SUPABASE_ANON_KEY, optional
// MAX_PLAY_MS (default 1500). Exit 0 = PASS, 1 = FAIL.
import { fileURLToPath } from 'node:url'

export async function runLivePlaybackCheck({ supabaseUrl, anonKey, maxMs = 1500 }, fetchImpl = fetch, now = () => Date.now()) {
  if (!supabaseUrl || !anonKey) return { ok: false, reason: 'config_missing' }
  const base = String(supabaseUrl).replace(/\/+$/, '')
  const headers = { apikey: anonKey, Authorization: `Bearer ${anonKey}` }
  const rows = await fetchImpl(`${base}/rest/v1/tracks?select=audio_128_url,audio_320_url&status=eq.published&limit=1`, { headers })
  if (!rows.ok) return { ok: false, reason: `catalog_${rows.status}` }
  let list = []
  try { list = await rows.json() } catch { list = [] }
  const raw = list?.[0]?.audio_128_url || list?.[0]?.audio_320_url
  const track = raw ? String(raw).split('/').filter(Boolean).pop() : ''
  if (!track) return { ok: false, reason: 'no_published_track' }

  const t0 = now()
  const mint = await fetchImpl(`${base}/functions/v1/get-audio-url`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'preview', track }),
  })
  if (!mint.ok) return { ok: false, reason: `mint_${mint.status}` }
  let url = ''
  try { url = String((await mint.json())?.url || '') } catch { url = '' }
  if (!url) return { ok: false, reason: 'mint_empty' }
  // Never fetch an arbitrary URL taken from a response (SSRF): https only,
  // and only the audio storage / Supabase hosts the app itself uses.
  let host = ''
  try {
    const u = new URL(url)
    if (u.protocol === 'https:') host = u.hostname
  } catch { host = '' }
  const allowed = host.endsWith('.tigrisfiles.io') || host.endsWith('.storage.dev') || host.endsWith('.supabase.co') || host === new URL(base).hostname
  if (!allowed) return { ok: false, reason: 'mint_host_not_allowed' }
  const audio = await fetchImpl(url, { headers: { Range: 'bytes=0-4095' } })
  if (audio.status !== 200 && audio.status !== 206) return { ok: false, reason: `audio_${audio.status}` }
  const bytes = (await audio.arrayBuffer()).byteLength
  const ms = now() - t0
  if (bytes < 1024) return { ok: false, reason: 'audio_too_small', ms }
  if (ms > maxMs) return { ok: false, reason: 'too_slow', ms }
  return { ok: true, ms }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const res = await runLivePlaybackCheck({
    supabaseUrl: process.env.SUPABASE_URL,
    anonKey: process.env.SUPABASE_ANON_KEY,
    maxMs: Number(process.env.MAX_PLAY_MS) || 1500,
  }).catch((err) => ({ ok: false, reason: `exception_${err?.name || 'error'}` }))
  if (res.ok) console.log(`live playback check: PASS (${res.ms} ms to first audio bytes)`)
  else {
    console.error(`::error::live playback check FAIL: ${res.reason}${res.ms ? ` (${res.ms} ms)` : ''}`)
    process.exit(1)
  }
}

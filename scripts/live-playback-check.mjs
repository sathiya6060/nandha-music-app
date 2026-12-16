#!/usr/bin/env node
// Live playback check (v1.2.29, measure method corrected v1.2.34):
// proves the real click-to-play backend path after a deploy and that
// it finishes inside the budget (owner rule: click-to-play < 1.5 s).
//
// What a click actually pays (16 Dec 2026 root cause): the catalog
// is already loaded on Home before the tap, and a signed-in click
// reuses the prefetched mint — manual play_timing measured
// 806/808 ms live. The old check timed catalog + mint + audio
// sequentially from a cold CI runner (cold DNS/TLS, cold Edge
// Function), so it reported 2522 ms too_slow for a path no user
// click takes. Corrected method, same 1.5 s budget:
//   - catalog read is SETUP (untimed, reported as catalogMs) —
//     it happens at page load, not at click;
//   - the timed path is mint -> first audio bytes, run 3 times;
//   - the gate is the MEDIAN attempt: attempt 1 absorbs cold
//     DNS/TLS/Edge start, a single network spike cannot roll back
//     a good deploy, and a genuinely slow backend (median over
//     budget) still fails loudly.
// Guest-only and read-only: anon key, no sign-in, no writes, no
// secrets printed. Config via env only: SUPABASE_URL,
// SUPABASE_ANON_KEY, optional MAX_PLAY_MS (default 1500).
// Exit 0 = PASS, 1 = FAIL.
import { fileURLToPath } from 'node:url'

const ATTEMPTS = 3

async function timedAttempt({ base, headers, track }, fetchImpl, now) {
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
  const mintMs = now() - t0
  // Never fetch an arbitrary URL taken from a response (SSRF): https only,
  // and only the audio storage / Supabase hosts the app itself uses.
  // Rebuild from a fixed origin: only the exact audio host the app uses
  // (docs/architecture.md) or the configured Supabase origin. The minted
  // host itself is never fetched, so a compromised response cannot steer
  // this check to an arbitrary server.
  let audioUrl = ''
  try {
    const u = new URL(url)
    if (u.protocol === 'https:' && u.hostname === 'nandha-music-audio.t3.tigrisfiles.io') {
      audioUrl = `https://nandha-music-audio.t3.tigrisfiles.io${u.pathname}${u.search}`
    } else if (u.protocol === 'https:' && u.origin === new URL(base).origin) {
      audioUrl = `${new URL(base).origin}${u.pathname}${u.search}`
    }
  } catch { audioUrl = '' }
  if (!audioUrl) return { ok: false, reason: 'mint_host_not_allowed' }
  const audio = await fetchImpl(audioUrl, { headers: { Range: 'bytes=0-4095' } })
  if (audio.status !== 200 && audio.status !== 206) return { ok: false, reason: `audio_${audio.status}` }
  const bytes = (await audio.arrayBuffer()).byteLength
  const ms = now() - t0
  if (bytes < 1024) return { ok: false, reason: 'audio_too_small', ms }
  return { ok: true, ms, mintMs, audioMs: ms - mintMs }
}

export async function runLivePlaybackCheck({ supabaseUrl, anonKey, maxMs = 1500 }, fetchImpl = fetch, now = () => Date.now()) {
  if (!supabaseUrl || !anonKey) return { ok: false, reason: 'config_missing' }
  let base = String(supabaseUrl)
  while (base.endsWith('/')) base = base.slice(0, -1)
  const headers = { apikey: anonKey, Authorization: `Bearer ${anonKey}` }
  // Setup, untimed: pick a published track the way Home already has
  // the catalog loaded before any Play tap.
  const catalogT0 = now()
  const rows = await fetchImpl(`${base}/rest/v1/tracks?select=audio_128_url,audio_320_url&status=eq.published&limit=1`, { headers })
  if (!rows.ok) return { ok: false, reason: `catalog_${rows.status}` }
  let list = []
  try { list = await rows.json() } catch { list = [] }
  const raw = list?.[0]?.audio_128_url || list?.[0]?.audio_320_url
  const track = raw ? String(raw).split('/').filter(Boolean).pop() : ''
  if (!track) return { ok: false, reason: 'no_published_track' }
  const catalogMs = now() - catalogT0

  const attempts = []
  for (let i = 0; i < ATTEMPTS; i += 1) {
    const attempt = await timedAttempt({ base, headers, track }, fetchImpl, now)
    // A hard failure (mint/audio/host) is never averaged away.
    if (!attempt.ok) return { ...attempt, catalogMs, attempts }
    attempts.push(attempt)
  }
  const sorted = [...attempts].sort((a, b) => a.ms - b.ms)
  const median = sorted[Math.floor(sorted.length / 2)]
  const result = { ms: median.ms, mintMs: median.mintMs, audioMs: median.audioMs, catalogMs, attempts }
  if (median.ms > maxMs) return { ok: false, reason: 'too_slow', ...result }
  return { ok: true, ...result }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const res = await runLivePlaybackCheck({
    supabaseUrl: process.env.SUPABASE_URL,
    anonKey: process.env.SUPABASE_ANON_KEY,
    maxMs: Number(process.env.MAX_PLAY_MS) || 1500,
  }).catch((err) => ({ ok: false, reason: `exception_${err?.name || 'error'}` }))
  const legs = res.attempts?.length
    ? ` attempts=[${res.attempts.map((a) => `${a.ms}ms(mint ${a.mintMs}+audio ${a.audioMs})`).join(', ')}] catalogSetup=${res.catalogMs}ms`
    : ''
  if (res.ok) console.log(`live playback check: PASS (median ${res.ms} ms mint->first audio bytes;${legs})`)
  else {
    console.error(`::error::live playback check FAIL: ${res.reason}${res.ms ? ` (median ${res.ms} ms)` : ''}${legs}`)
    process.exit(1)
  }
}

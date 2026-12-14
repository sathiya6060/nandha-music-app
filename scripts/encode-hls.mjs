// Encode published tracks to AES-128 HLS and register their keys.
// Runs in GitHub Actions (.github/workflows/encode-hls.yml), never in the
// browser. Configuration comes ONLY from environment variables (no CLI
// path arguments):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   (service role: writes audio_keys)
//   TIGRIS_ACCESS_KEY_ID, TIGRIS_SECRET_ACCESS_KEY (write access to the audio bucket)
//   TIGRIS_ENDPOINT (default https://t3.storage.dev), TIGRIS_BUCKET (default nandha-music-audio)
//   TRACK_SLUG   optional: encode just this slug
//   MAX_TRACKS   optional batch size (default 5)
//   DRY_RUN=1    list what would be encoded, change nothing
//
// Order matters: segments first, playlist second, the audio_keys row LAST.
// get-audio-url treats the key row as "this track is HLS-ready", so a
// half-uploaded track is never served.
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { encodeHls } from './lib/hlsEncode.mjs'
import { envValue, parseRestBodyText } from './lib/encodeHlsHelpers.mjs'

const env = (name, fallback = '') => envValue(process.env[name], fallback)
const SUPABASE_URL = env('SUPABASE_URL').replace(/\/{1,8}$/, '')
const SERVICE_KEY = env('SUPABASE_SERVICE_ROLE_KEY')
const BUCKET = env('TIGRIS_BUCKET', 'nandha-music-audio')
const MAX_TRACKS = Math.max(1, Number.parseInt(env('MAX_TRACKS', '5'), 10) || 5)
const DRY_RUN = env('DRY_RUN') === '1'
const ONLY_SLUG = env('TRACK_SLUG')
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,79}$/

function need(name, value) {
  if (!value) {
    console.error(`encode-hls: ${name} is not set`)
    process.exit(1)
  }
}
need('SUPABASE_URL', SUPABASE_URL)
need('SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY)
if (!DRY_RUN) {
  need('TIGRIS_ACCESS_KEY_ID', env('TIGRIS_ACCESS_KEY_ID'))
  need('TIGRIS_SECRET_ACCESS_KEY', env('TIGRIS_SECRET_ACCESS_KEY'))
}
if (ONLY_SLUG && !SLUG_RE.test(ONLY_SLUG)) {
  console.error('encode-hls: TRACK_SLUG is not a valid slug')
  process.exit(1)
}

async function rest(path, init = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
      authorization: `Bearer ${SERVICE_KEY}`,
      'content-type': 'application/json',
      ...(init.headers || {}),
    },
  })
  // Text first: return=minimal writes can succeed with an empty body,
  // where res.json() would throw and mark the track failed.
  const text = await res.text()
  if (!res.ok) throw new Error(`supabase ${path.split('?')[0]} -> ${res.status}`)
  return parseRestBodyText(text)
}

async function pendingTracks() {
  const slugFilter = ONLY_SLUG ? `&slug=eq.${encodeURIComponent(ONLY_SLUG)}` : ''
  const tracks = await rest(`tracks?select=id,slug,audio_128_url&status=eq.published${slugFilter}&limit=1000`)
  const keyed = await rest('audio_keys?select=track_id&limit=1000')
  const have = new Set((keyed || []).map((r) => r.track_id))
  return (tracks || [])
    .filter((t) => SLUG_RE.test(String(t.slug || '')) && /^audio\/[a-z0-9-]{1,80}\.mp3$/.test(String(t.audio_128_url || '')) && !have.has(t.id))
    .slice(0, MAX_TRACKS)
}

const s3 = DRY_RUN
  ? null
  : new S3Client({
      region: 'auto',
      endpoint: env('TIGRIS_ENDPOINT', 'https://t3.storage.dev'),
      credentials: {
        accessKeyId: env('TIGRIS_ACCESS_KEY_ID'),
        secretAccessKey: env('TIGRIS_SECRET_ACCESS_KEY'),
      },
    })

async function download(key) {
  const out = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }))
  return new Uint8Array(await out.Body.transformToByteArray())
}

async function upload(key, body, contentType) {
  await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: body, ContentType: contentType }))
}

const work = await pendingTracks()
console.log(`encode-hls: ${work.length} track(s) to encode${DRY_RUN ? ' (dry run)' : ''}`)
let failed = 0
for (const track of work) {
  console.log(`- ${track.slug}`)
  if (DRY_RUN) continue
  try {
    const mp3 = await download(track.audio_128_url)
    const { playlist, segments, keyHex } = await encodeHls(mp3)
    for (const seg of segments) await upload(`hls/${track.slug}/${seg.name}`, seg.bytes, 'video/mp2t')
    await upload(`hls/${track.slug}/index.m3u8`, playlist, 'application/vnd.apple.mpegurl')
    await rest('audio_keys?on_conflict=track_id', {
      method: 'POST',
      headers: { prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ track_id: track.id, key_hex: keyHex }),
    })
    console.log(`  encoded ${segments.length} segment(s)`)
  } catch (e) {
    failed += 1
    console.error(`  FAILED ${track.slug}: ${String(e?.message || e).slice(0, 300)}`)
  }
}
if (failed > 0) process.exit(1)

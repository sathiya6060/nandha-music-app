#!/usr/bin/env node
import { previewMintTrack } from './lib/apiGateMint.mjs';
// All-API status gate (v1.2.46): read + write path proof for every API in
// docs/monitoring.md inventory. Runs against the PREVIEW deployment in
// deploy.yml BEFORE production deploy; any failure stops the deploy.
// Read: Supabase REST tracks/albums/artists/lyrics/playlists, auth health,
// storage buckets. Write: CSP report POST (own Function), auth token
// endpoint (invalid grant must answer, not 5xx), signed-audio mint POST.
// No user data is mutated. Usage: node scripts/api-status-gate.mjs [baseUrl]
let base = (process.argv[2] || process.env.API_GATE_URL || 'https://nandhamusic.pages.dev').replace(/\/$/, '')
const supabase = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '')
const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
const hostMatch = base.match(/^https:[/][/]([a-z0-9-]+[.]nandhamusic[.]pages[.]dev|nandhamusic[.]pages[.]dev|nandhamusic[.]com|www[.]nandhamusic[.]com)$/); if (!hostMatch) { console.error('API GATE FAIL base host not allowlisted', base); process.exit(1) } base = 'https://' + hostMatch[1]; let failures = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures += 1
}
check('supabase env present', Boolean(supabase && anon))
const headers = { apikey: anon, Authorization: `Bearer ${anon}` }
let firstTrackId = ''
let firstTrackSlug = ''
for (const table of ['tracks', 'albums', 'artists', 'lyrics', 'playlists']) {
  const res = await fetch(`${supabase}/rest/v1/${table}?select=${table === 'tracks' ? 'id,slug' : 'id'}&limit=1`, { headers })
  const body = await res.text()
  check(`read ${table}`, res.status === 200, String(res.status))
  if (table === 'tracks' && res.status === 200) {
    try { const row = JSON.parse(body)[0]; firstTrackId = row?.id || ''; firstTrackSlug = row?.slug || '' } catch { firstTrackId = ''; firstTrackSlug = '' }
  }
}
const authHealth = await fetch(`${supabase}/auth/v1/health`, { headers })
check('read auth health', authHealth.status === 200, String(authHealth.status))
const storage = await fetch(`${supabase}/storage/v1/bucket`, { headers })
check('read storage buckets', storage.status < 500, String(storage.status))

const csp = await fetch(`${base}/api/csp-report`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/csp-report' },
  body: JSON.stringify({ 'csp-report': { 'document-uri': base, 'violated-directive': 'gate-check' } }),
})
check('write csp-report POST', csp.status < 400, String(csp.status))

const token = await fetch(`${supabase}/auth/v1/token?grant_type=password`, {
  method: 'POST',
  headers: { ...headers, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'gate-check@example.invalid', password: crypto.randomUUID() }),
})
check('write auth token endpoint answers', token.status >= 400 && token.status < 500, String(token.status))

if (firstTrackId) {
  const mint = await fetch(`${supabase}/functions/v1/get-audio-url`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'preview', track: previewMintTrack({ slug: firstTrackSlug }) }),
  })
  check('write signed-audio mint POST', mint.status === 200, String(mint.status))
} else {
  check('write signed-audio mint POST', false, 'no track id from read path')
}

console.log(failures === 0 ? 'API GATE PASS' : `API GATE FAIL (${failures})`)
process.exit(failures === 0 ? 0 : 1)

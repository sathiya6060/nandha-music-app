// Wait until the Cloudflare preview serves THIS build: version.json commit
// matches the deploy sha AND every hashed JS/CSS asset in index.html returns
// 200. Prevents PageSpeed/cover gates scoring a half-propagated preview
// (stale asset 404 -> best-practices 0.96, deploy run 50502866307).
// Gate thresholds are unchanged; this only waits, then fails loudly.
import { parseAssetUrls, versionMatches, isAllowedPreviewBase } from './lib/previewAssets.mjs'
const base = (process.argv[2] || '').replace(/\/$/, '')
const sha = process.env.EXPECTED_SHA || ''
if (!isAllowedPreviewBase(base)) { console.error('preview url host not allowed'); process.exit(2) }
if (!base) { console.error('usage: wait-preview-assets.mjs <preview-url>'); process.exit(2) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
for (let attempt = 1; attempt <= 36; attempt++) {
  const cb = `?cb=${Date.now()}`
  try {
    const v = await fetch(`${base}/version.json${cb}`, { headers: { 'cache-control': 'no-cache' } })
    const json = v.ok ? await v.json() : null
    const idx = await fetch(`${base}/${cb}`, { headers: { 'cache-control': 'no-cache' } })
    const html = idx.ok ? await idx.text() : ''
    const assets = parseAssetUrls(html, `${base}/`)
    const bad = []
    for (const u of assets) { const r = await fetch(u, { headers: { 'cache-control': 'no-cache' } }); if (!r.ok) bad.push(`${r.status} ${new URL(u).pathname.replace(/[^a-zA-Z0-9/_.-]/g, '')}`) }
    console.log(`attempt ${attempt}: version=${json?.version} commit=${json?.commitSha} assets=${assets.length} bad=${bad.length}`)
    if (versionMatches(json, sha) && assets.length > 0 && bad.length === 0) { console.log('PREVIEW ASSETS READY'); process.exit(0) }
    if (bad.length) console.log('not ready:', bad.join(', '))
  } catch (e) { console.log(`attempt ${attempt} error: ${e.message}`) }
  await sleep(10000)
}
console.error('PREVIEW ASSETS NOT READY after 6 minutes'); process.exit(1)

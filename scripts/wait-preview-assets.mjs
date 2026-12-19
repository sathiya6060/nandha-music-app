// Wait until the Cloudflare preview serves THIS build: version.json commit
// matches the deploy sha AND every hashed JS/CSS asset in index.html returns
// 200. Prevents PageSpeed/cover gates scoring a half-propagated preview
// (stale asset 404 -> best-practices 0.96, deploy run 50502866307).
// Gate thresholds are unchanged; this only waits, then fails loudly.
import { parseAssetUrls, versionMatches } from './lib/previewAssets.mjs'
const raw = process.argv[2] || ''
const sha = process.env.EXPECTED_SHA || ''
let origin
try {
  const u = new URL(raw)
  const hostOk = u.hostname === 'nandhamusic.pages.dev' || u.hostname.endsWith('.nandhamusic.pages.dev')
  if (u.protocol !== 'https:' || !hostOk) throw new Error('host not allowed')
  origin = `https://${u.hostname}`
} catch {
  console.error('preview url host not allowed')
  process.exit(2)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const clean = (v) => String(v ?? '').replace(/[^a-zA-Z0-9.-]/g, '').slice(0, 40)
for (let attempt = 1; attempt <= 36; attempt++) {
  const cb = `?cb=${Date.now()}`
  try {
    const v = await fetch(`${origin}/version.json${cb}`, { headers: { 'cache-control': 'no-cache' } })
    const json = v.ok ? await v.json() : null
    const idx = await fetch(`${origin}/${cb}`, { headers: { 'cache-control': 'no-cache' } })
    const html = idx.ok ? await idx.text() : ''
    const assets = parseAssetUrls(html, `${origin}/`).filter((a) => a.startsWith(`${origin}/assets/`))
    let bad = 0
    for (const a of assets) {
      const path = new URL(a).pathname.replace(/[^a-zA-Z0-9/_.-]/g, '')
      const r = await fetch(`${origin}${path}`, { headers: { 'cache-control': 'no-cache' } })
      if (!r.ok) bad++
    }
    console.log(`attempt ${attempt}: version=${clean(json?.version)} commit=${clean(json?.commitSha)} assets=${assets.length} bad=${bad}`)
    if (versionMatches(json, sha) && assets.length > 0 && bad === 0) { console.log('PREVIEW ASSETS READY'); process.exit(0) }
  } catch {
    console.log(`attempt ${attempt} error`)
  }
  await sleep(10000)
}
console.error('PREVIEW ASSETS NOT READY after 6 minutes')
process.exit(1)

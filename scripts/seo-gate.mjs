#!/usr/bin/env node
// SEO deploy gate (v1.2.46): runs against the PREVIEW deployment in
// deploy.yml BEFORE production deploy; any failure stops the deploy.
// Checks: title, meta description, canonical, WebSite structured data
// (name "Nandha Music"), favicon, sitemap exactly 14 URLs, robots.txt,
// noindex on private pages, unknown slug 404, unknown path 404,
// song-page share meta. Usage: node scripts/seo-gate.mjs [baseUrl]
const base = (process.argv[2] || process.env.SEO_GATE_URL || 'https://nandhamusic.pages.dev').replace(/\/$/, '')
let failures = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures += 1
}
const get = async (path) => {
  const res = await fetch(base + path, { redirect: 'manual' })
  return { res, text: await res.text() }
}

const home = await get('/')
check('home 200', home.res.status === 200, String(home.res.status))
check('home title', /<title>[^<]*Nandha Music[^<]*<\/title>/.test(home.text))
check('home meta description', /<meta[^>]+name="description"[^>]+content="[^"]+"/.test(home.text))
check('home canonical', /<link[^>]+rel="canonical"[^>]+href="https:\/\/nandhamusic\.com\/?"/.test(home.text))
check('home favicon', /<link[^>]+rel="(icon|shortcut icon)"/.test(home.text))
check('WebSite schema name', home.text.includes('"@type":"WebSite"') || home.text.includes('"@type": "WebSite"'))
check('WebSite schema Nandha Music', home.text.includes('"name":"Nandha Music"') || home.text.includes('"name": "Nandha Music"'))
check('home og meta', home.text.includes('property="og:title"') && home.text.includes('property="og:image"'))

const sitemap = await get('/sitemap.xml')
const urls = [...sitemap.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
check('sitemap 200', sitemap.res.status === 200, String(sitemap.res.status))
check('sitemap exactly 14 URLs', urls.length === 14, `${urls.length} URLs`)

const robots = await get('/robots.txt')
check('robots 200 + sitemap line', robots.res.status === 200 && /sitemap/i.test(robots.text))

for (const path of ['/login', '/admin', '/search', '/library', '/settings']) {
  const page = await get(path)
  const tag = page.res.headers.get('x-robots-tag') || ''
  check(`noindex ${path}`, page.res.status === 200 && /noindex/.test(tag), `${page.res.status} ${tag}`)
}

const unknownSlug = await get('/track/unknown-slug-gate-check-404')
check('unknown slug 404', unknownSlug.res.status === 404, String(unknownSlug.res.status))
const unknownPath = await get('/unknown-probe-path-gate-check')
check('unknown path 404', unknownPath.res.status === 404, String(unknownPath.res.status))

const trackUrl = urls.find((u) => u.includes('/track/'))
if (trackUrl) {
  const song = await get(new URL(trackUrl).pathname)
  check('song page 200', song.res.status === 200, String(song.res.status))
  check('song share meta', song.text.includes('property="og:title"') && song.text.includes('rel="canonical"'))
  check('song structured data', song.text.includes('MusicRecording'))
} else {
  check('song page in sitemap', false, 'no /track/ URL')
}

const version = await get('/version.json')
check('static asset 200', version.res.status === 200, String(version.res.status))

console.log(failures === 0 ? 'SEO GATE PASS' : `SEO GATE FAIL (${failures})`)
process.exit(failures === 0 ? 0 : 1)

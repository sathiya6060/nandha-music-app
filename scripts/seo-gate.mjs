#!/usr/bin/env node
import { isPublicPagesIndexable } from './lib/seoGate.mjs';
// SEO deploy gate (v1.2.46): runs against the PREVIEW deployment in
// deploy.yml BEFORE production deploy; any failure stops the deploy.
// Checks: title, meta description, canonical, WebSite structured data
// (name "Nandha Music"), favicon, sitemap exactly 14 URLs, robots.txt,
// noindex on private pages, unknown slug 404, unknown path 404,
// song-page share meta. Usage: node scripts/seo-gate.mjs [baseUrl]
let base = (process.argv[2] || process.env.SEO_GATE_URL || 'https://nandhamusic.pages.dev').replace(/\/$/, '')
const hostMatch = base.match(/^https:[/][/]([a-z0-9-]+[.]nandhamusic[.]pages[.]dev|nandhamusic[.]pages[.]dev|nandhamusic[.]com|www[.]nandhamusic[.]com)$/); if (!hostMatch) { console.error('SEO GATE FAIL base host not allowlisted', base); process.exit(1) } base = 'https://' + hostMatch[1]; let failures = 0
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
check('home canonical', /<link[^>]+rel="canonical"[^>]+href="https:\/\/([a-z0-9-]+\.)?nandhamusic\.(com|pages\.dev)\/?"/.test(home.text))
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
  check(`noindex ${path}`, (page.res.status === 200 || page.res.status === 308) && /noindex/.test(tag), `${page.res.status} ${tag}`)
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

// Google Search Console pre-submit verification (v1.2.46): fail = no submit/deploy.
check('https base', base.startsWith('https://'))
check('mobile viewport meta', /<meta[^>]+name="viewport"[^>]+width=device-width/.test(home.text))
check('sitemap valid xml', sitemap.text.includes('<urlset') && sitemap.text.includes('</urlset>'))
check('robots allows crawl', !/Disallow:\s*\/\s*$/m.test(robots.text))
check('robots sitemap line', /Sitemap:\s*https:\/\/([a-z0-9-]+\.)?nandhamusic\.(com|pages\.dev)\/sitemap\.xml/i.test(robots.text))
check('public pages indexable (no noindex)', isPublicPagesIndexable({ hostname: new URL(base).hostname, xRobotsTag: home.res.headers.get('x-robots-tag') || '', html: home.text }));
console.log('indexable pages:', urls.join(' '))
console.log('excluded (noindex private): /login /admin /search /library /settings')
for (const u of urls) { const p = new URL(u).pathname; const r = await get(p); check(`sitemap fetch ok ${p}`, r.res.status === 200, String(r.res.status)) }
const faviconHref = (home.text.match(/<link[^>]+rel="(?:icon|shortcut icon)"[^>]+href="([^"]+)"/) || [])[1] || '/favicon.ico'
const favicon = await fetch(new URL(faviconHref, base))
check('favicon crawlable', favicon.status === 200, `${faviconHref} ${favicon.status}`)
const favBuf = Buffer.from(await favicon.arrayBuffer()); let favSquare = false; if (favBuf[0] === 0x89) favSquare = favBuf.readUInt32BE(16) === favBuf.readUInt32BE(20); else if (favBuf[0] === 0 && favBuf[2] === 1) favSquare = favBuf[6] === favBuf[7]; else { const parts = (favBuf.toString('utf8').split('viewBox="')[1] || '').split('"')[0].split(' '); favSquare = parts.length === 4 && parts[2] === parts[3] } check('favicon square', favSquare, faviconHref); const internal = home.text.split('href="/').slice(1).map((s) => '/' + s.split('"')[0]).filter((h) => !h.startsWith('//')).slice(0, 12)
for (const href of internal) { const r = await get(href.split('#')[0] || '/'); check(`internal link ${href}`, r.res.status < 400, String(r.res.status)) }
console.log(failures === 0 ? 'SEO GATE PASS' : `SEO GATE FAIL (${failures})`)
process.exit(failures === 0 ? 0 : 1)

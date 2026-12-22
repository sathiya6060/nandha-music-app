// SEO/speed P0 (v1.2.12): dynamic sitemap + per-route meta at the edge.
// v1.2.16 small-gap batch: brand-title dedupe, real sitemap lastmod,
// richer track meta + absolute og:image, noindex app routes, alias 301s.
// v1.2.17: raw-HTML MusicRecording/MusicAlbum/BreadcrumbList JSON-LD +
// crawler-visible prerendered body (title, credits, DB Tamil lyrics,
// track/album/artist lists, internal links) on home + detail routes.
// The prerender is the same visible content the SPA shows; main.jsx
// removes it synchronously before React mounts (no cloaking, no
// hidden text, guest gate/player untouched). v1.2.45: _routes.json scopes invocation to SEO routes; see docs/architecture.md.
import { SITE, slugify, istToday, released, buildSitemapXml } from './_sitemap.js'
export { slugify, istToday, buildSitemapXml }
const BRAND = 'Nandha Music'; export const NO_STORE = 'no-cache, no-store, must-revalidate'; export function applyZapHeaders(h, sitemap = false) { h.set('cache-control', NO_STORE); h.set('pragma', 'no-cache'); h.set('expires', '0'); h.delete('access-control-allow-origin'); h.delete('access-control-allow-credentials'); h.set('x-permitted-cross-domain-policies', 'none'); h.set('cross-origin-opener-policy', 'same-origin'); h.set('cross-origin-resource-policy', sitemap ? 'same-origin' : 'same-site'); h.set('cross-origin-embedder-policy', sitemap ? 'require-corp' : 'credentialless'); h.delete('age'); h.delete('cf-cache-status'); h.delete('x-cache'); return h } export function withZapHeaders(res, sitemap = false) { return new Response(res.body, { status: res.status, statusText: res.statusText, headers: applyZapHeaders(new Headers(res.headers), sitemap) }) }
const KNOWN = [
  /^\/$/, /^\/(discover|search|library|liked|playlists|epk|profile|submit|settings|login|signup|press|artist|about|forgot-password|reset-password|privacy|terms|cookies|refund)\/?$/,
  /^\/(playlist|artist|album|track|mix)\/[^/]+\/?$/,
  /^\/admin(\/.*)?$/,
]
// React Router matches case-insensitively (/Library renders), so the
// 404-status gate must too, or a valid page gets a false 404.
export function isKnownRoute(pathname) { return KNOWN.some((re) => re.test(String(pathname).toLowerCase())) }

// Alias routes (App.jsx Navigate targets) served as real 301s so
// crawlers and shares land on the canonical page, not a JS redirect.
export const ALIASES = { '/signup': '/login?mode=signup', '/press': '/epk', '/artist': '/discover', '/about': '/epk' }
export function aliasTarget(pathname) { return ALIASES[pathname.replace(/\/$/, '') || '/'] || null }

// App/private routes: thin shells or personal pages. noindex via meta
// (robots.txt must NOT disallow them, or Google never sees the tag;
// /admin/ stays disallowed as a security boundary).
const NOINDEX = [/^\/(search|library|liked|playlists|profile|submit|settings|login|forgot-password|reset-password)\/?$/, /^\/(playlist|mix)\/[^/]+\/?$/, /^\/admin(\/.*)?$/]
export function isNoindexRoute(pathname) { return NOINDEX.some((re) => re.test(pathname)) }
export function injectNoindex(html) {
  if (/<meta name="robots"/.test(html)) return html.replace(/(<meta name="robots" content=")[^"]*(")/, '$1noindex, nofollow$2')
  return html.replace(/<meta name="description"/, '<meta name="robots" content="noindex, nofollow" />\n    <meta name="description"')
}

// Title builder that never repeats the brand: artist "Nandha Music"
// stays "Nandha Music"; album "X — Nandha Music" becomes
// "X | Nandha Music" instead of "X — Nandha Music | Nandha Music".
export function brandTitle(name) {
  const clean = String(name || '').trim().replace(/\s*[|—–-]\s*Nandha Music\s*$/i, '').trim()
  if (!clean || clean.toLowerCase() === BRAND.toLowerCase()) return BRAND
  return `${clean} | ${BRAND}`
}
export function absoluteImage(image) {
  if (!image) return `${SITE}/assets/nandha-og.jpg`
  if (/^https?:\/\//i.test(image)) return image
  return `${SITE}${image.startsWith('/') ? '' : '/'}${image}`
}
export function trackDescription(t, name) {
  const genre = t.genre || t.language || 'Tamil'
  const credits = [t.composer && `composed by ${t.composer}`, t.lyricist && t.lyricist !== t.composer && `lyrics by ${t.lyricist}`].filter(Boolean).join(', ')
  const year = t.release_date ? String(t.release_date).slice(0, 4) : ''
  return `Listen to ${name} on Nandha Music — ${genre} song${credits ? ` ${credits}` : ''}${year ? ` (${year})` : ''}. Stream Tamil devotional, love and melody songs on the official Nandha Music label.`
}


// Stable entity ids (schema skill: one @id per entity, absolute URLs,
// only visible/true facts, omit unknown fields — never placeholders).
export const MUSIC_GROUP_ID = `${SITE}/#musicgroup`
export const WEBSITE_ID = `${SITE}/#website`
export function isoDuration(sec) {
  const n = Math.round(Number(sec))
  if (!Number.isFinite(n) || n <= 0) return null
  const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), s = n % 60
  return `PT${h ? `${h}H` : ''}${m ? `${m}M` : ''}${s || (!h && !m) ? `${s}S` : ''}`
}
export function isoDate(v) {
  const d = v ? String(v).slice(0, 10) : ''
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) ? d : null
}
function artistRef(name) {
  return { '@type': 'MusicGroup', '@id': MUSIC_GROUP_ID, name: name || BRAND, url: `${SITE}/artist/${slugify(name || BRAND)}` }
}
export function trackJsonLd(t, { album = null, artistName = BRAND } = {}) {
  const name = t.title_en || t.title_ta
  const out = {
    '@context': 'https://schema.org', '@type': 'MusicRecording',
    '@id': `${SITE}/track/${t.slug}#recording`, name,
    url: `${SITE}/track/${t.slug}`, byArtist: artistRef(artistName),
    inLanguage: 'ta', genre: t.genre || 'Tamil',
  }
  if (t.title_ta && t.title_ta !== name) out.alternateName = t.title_ta
  const dur = isoDuration(t.duration_sec); if (dur) out.duration = dur
  const pub = isoDate(t.release_date); if (pub) out.datePublished = pub
  if (t.cover_url) out.image = absoluteImage(t.cover_url)
  if (album?.title_en) out.inAlbum = { '@type': 'MusicAlbum', '@id': `${SITE}/album/${slugify(album.title_en)}#album`, name: album.title_en, url: `${SITE}/album/${slugify(album.title_en)}` }
  if (t.composer) out.composer = { '@type': 'Person', name: t.composer }
  if (t.lyricist) out.lyricist = { '@type': 'Person', name: t.lyricist }
  return out
}
export function albumJsonLd(al, { tracks = [], artistName = BRAND } = {}) {
  const slug = slugify(al.title_en), name = al.title_en || al.title_ta
  const out = {
    '@context': 'https://schema.org', '@type': 'MusicAlbum',
    '@id': `${SITE}/album/${slug}#album`, name, url: `${SITE}/album/${slug}`,
    byArtist: artistRef(artistName), inLanguage: 'ta',
  }
  if (al.title_ta && al.title_ta !== name) out.alternateName = al.title_ta
  const pub = isoDate(al.release_date); if (pub) out.datePublished = pub
  if (al.genre) out.genre = al.genre
  if (al.cover_url) out.image = absoluteImage(al.cover_url)
  if (tracks.length) {
    out.numTracks = tracks.length
    out.track = tracks.map((t) => {
      const item = { '@type': 'MusicRecording', '@id': `${SITE}/track/${t.slug}#recording`, name: t.title_en || t.title_ta, url: `${SITE}/track/${t.slug}` }
      const dur = isoDuration(t.duration_sec); if (dur) item.duration = dur
      return item
    })
  }
  return out
}
export function artistJsonLd(a, { tracks = [], albums = [] } = {}) {
  const slug = slugify(a.name)
  const out = {
    '@context': 'https://schema.org', '@type': 'MusicGroup',
    '@id': MUSIC_GROUP_ID, name: a.name, url: `${SITE}/artist/${slug}`,
    genre: ['Tamil', 'Devotional', 'Melody'],
    sameAs: [
      'https://open.spotify.com/artist/13EYpk5XD5u1uAWQbQhrpv',
      'https://www.youtube.com/@officialnandhamusic',
      'https://www.instagram.com/nandhamusic.official',
      'https://www.facebook.com/profile.php?id=61596981507074',
      'https://www.threads.com/@nandhamusic.official',
    ],
  }
  if (tracks.length) out.track = tracks.map((t) => ({ '@type': 'MusicRecording', '@id': `${SITE}/track/${t.slug}#recording`, name: t.title_en || t.title_ta, url: `${SITE}/track/${t.slug}` }))
  if (albums.length) out.album = albums.map((al) => ({ '@type': 'MusicAlbum', '@id': `${SITE}/album/${slugify(al.title_en)}#album`, name: al.title_en, url: `${SITE}/album/${slugify(al.title_en)}` }))
  return out
}
export function breadcrumbJsonLd(items) {
  return {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE}${path}` })),
  }
}
export function jsonLdScript(obj) {
  // Escape </script> breakouts from DB text.
  return `<script type="application/ld+json" data-nandha-prerender>${JSON.stringify(obj).replaceAll('<', '\\u003c')}</script>`
}
export function injectPrerender(html, { jsonLd = [], bodyHtml = '' } = {}) {
  let out = html
  if (jsonLd.length) out = out.replace('</head>', `${jsonLd.map(jsonLdScript).join('\n')}\n  </head>`)
  if (bodyHtml) out = out.replace('<div id="root"></div>', `${bodyHtml}\n    <div id="root"></div>`)
  return out
}

function esc(s) { return String(s || '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;') }
export function injectMeta(html, { title, description, url, image, type }) {
  const t = esc(title), d = esc(description), u = esc(url), img = esc(absoluteImage(image))
  let out = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${t}</title>`)
    .replace(/(<meta name="description" content=")[^"]*(")/, `$1${d}$2`)
    .replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${t}$2`)
    .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${d}$2`)
    .replace(/(<meta property="og:type" content=")[^"]*(")/, `$1${esc(type || 'website')}$2`)
    .replace(/(<meta property="og:url" content=")[^"]*(")/, `$1${u}$2`)
    .replace(/(<meta property="og:image" content=")[^"]*(")/, `$1${img}$2`)
    .replace(/(<meta property="og:image:alt" content=")[^"]*(")/, `$1${t}$2`)
    .replace(/(<meta name="twitter:title" content=")[^"]*(")/, `$1${t}$2`)
    .replace(/(<meta name="twitter:description" content=")[^"]*(")/, `$1${d}$2`)
    .replace(/(<meta name="twitter:image" content=")[^"]*(")/, `$1${img}$2`)
    .replace(/(<meta name="twitter:image:alt" content=")[^"]*(")/, `$1${t}$2`)
    .replace(/(<link rel="canonical" href=")[^"]*(")/, `$1${u}$2`)
  // Cover images are square with unknown exact size — the shell's
  // 1200x630 hints describe only the default OG card, so drop them
  // whenever a catalog cover replaces it.
  if (image) out = out.replace(/\s*<meta property="og:image:(width|height)" content="[^"]*" \/>/g, '')
  return out
}

// --- Prerendered visible body (v1.2.17) ---
// Same facts the SPA renders (DB-true only; lyrics only from the DB
// Tamil row, never invented). Descriptive internal-link anchors.
// Styled by .seo-prerender in public/boot-guard.css (external CSS,
// CSP-safe); removed by main.jsx before React mounts.
function trackLink(t) {
  const name = t.title_en || t.title_ta || t.slug
  return `<li><a href="/track/${esc(t.slug)}">${esc(name)} — Tamil song by Nandha Music</a></li>`
}
function albumLink(al) {
  const name = al.title_en || al.title_ta
  return `<li><a href="/album/${esc(slugify(al.title_en))}">${esc(name)} — Nandha Music album</a></li>`
}
function publicNavLinks() { return '<nav aria-label="Site"><h2>Explore Nandha Music</h2><ul><li><a href="/discover">Discover Tamil songs</a></li><li><a href="/epk">Nandha Music press kit</a></li><li><a href="/privacy">Privacy Policy</a></li><li><a href="/terms">Terms &amp; Conditions</a></li><li><a href="/cookies">Cookie Policy</a></li><li><a href="/refund">Refund Policy</a></li></ul></nav>' } function linkList(heading, items) {
  return items.length ? `<h2>${esc(heading)}</h2><ul>${items.join('')}</ul>` : ''
}
function creditsLine(t) {
  const parts = []
  if (t.composer) parts.push(`Composed by ${t.composer}`)
  if (t.lyricist && t.lyricist !== t.composer) parts.push(`Lyrics by ${t.lyricist}`)
  if (t.genre) parts.push(`${t.genre} song`)
  const pub = isoDate(t.release_date); if (pub) parts.push(`Released ${pub}`)
  const dur = isoDuration(t.duration_sec)
  if (dur) { const n = Math.round(Number(t.duration_sec)); parts.push(`Duration ${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`) }
  return parts.join(' · ')
}
export function lyricLines(row) {
  const lines = Array.isArray(row?.lines) ? row.lines : []
  return lines.map((l) => (typeof l === 'string' ? l : typeof l?.text === 'string' ? l.text : '')).filter(Boolean).slice(0, 200)
}
export function prerenderTrack(t, { album = null, artistName = BRAND, lyrics = [], moreTracks = [] } = {}) {
  const name = t.title_en || t.title_ta
  const credits = creditsLine(t)
  const albumHtml = album?.title_en ? `<p>From the album <a href="/album/${esc(slugify(album.title_en))}">${esc(album.title_en)} — Nandha Music album</a>.</p>` : ''
  const lyricsHtml = lyrics.length
    ? `<h2>${esc(name)} Tamil lyrics</h2><p lang="ta">${lyrics.map(esc).join('<br />')}</p>` : ''
  return `<main class="seo-prerender" id="seo-prerender"><nav aria-label="Breadcrumb"><a href="/">Nandha Music home</a> · <a href="/artist/${esc(slugify(artistName))}">${esc(artistName)} artist page</a></nav>`
    + `<h1>${esc(name)} | Nandha Music</h1>`
    + (t.title_ta && t.title_ta !== name ? `<p lang="ta">${esc(t.title_ta)}</p>` : '')
    + `<p>Listen to ${esc(name)}, a Tamil ${esc(t.genre || 'melody')} song by ${esc(artistName)} on Nandha Music, the official Tamil music label for devotional, love and melody songs.</p>`
    + (credits ? `<p>${esc(credits)}</p>` : '') + albumHtml + lyricsHtml
    + linkList('More Tamil songs on Nandha Music', moreTracks.filter((x) => x.slug !== t.slug).map(trackLink))
    + `</main>`
}
export function prerenderAlbum(al, { tracks = [], artistName = BRAND, otherAlbums = [] } = {}) {
  const name = al.title_en || al.title_ta
  const pub = isoDate(al.release_date)
  const totalSec = tracks.reduce((sum, t) => sum + (Number(t.duration_sec) || 0), 0)
  const total = totalSec ? ` Total playing time ${Math.floor(totalSec / 60)}:${String(Math.round(totalSec % 60)).padStart(2, '0')} across ${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'}.` : ''
  const trackItems = tracks.map((t) => {
    const credits = creditsLine(t)
    return `<li><a href="/track/${esc(t.slug)}">${esc(t.title_en || t.title_ta || t.slug)} — Tamil song by Nandha Music</a>${credits ? ` — ${esc(credits)}` : ''}</li>`
  })
  return `<main class="seo-prerender" id="seo-prerender"><nav aria-label="Breadcrumb"><a href="/">Nandha Music home</a> · <a href="/artist/${esc(slugify(artistName))}">${esc(artistName)} artist page</a></nav>`
    + `<h1>${esc(name)} | Nandha Music</h1>`
    + (al.title_ta && al.title_ta !== name ? `<p lang="ta">${esc(al.title_ta)}</p>` : '')
    + `<p>Listen to the ${esc(name)} album by ${esc(artistName)} on Nandha Music, the official Tamil music label for devotional, love and melody songs${al.genre ? ` — ${esc(al.genre)} songs` : ''}${pub ? `, released ${pub}` : ''}.${esc(total)} Stream every song free on Nandha Music.</p>`
    + linkList(`${name} album track list`, trackItems)
    + linkList('More Nandha Music albums', otherAlbums.filter((x) => slugify(x.title_en) !== slugify(al.title_en)).map(albumLink))
    + `</main>`
}
export function prerenderArtist(a, { tracks = [], albums = [] } = {}) {
  return `<main class="seo-prerender" id="seo-prerender"><nav aria-label="Breadcrumb"><a href="/">Nandha Music home</a></nav>`
    + `<h1>${esc(a.name)}</h1>`
    + `<p>${esc(a.name)} is the official Tamil music label for devotional, love and melody songs. Stream the full ${esc(a.name)} catalog free — every Tamil song on this page plays on Nandha Music.</p>`
    + `<p lang="ta">நந்தா மியூசிக் — தமிழ் பக்தி, காதல் மற்றும் மெலடி பாடல்களுக்கான அதிகாரப்பூர்வ தமிழ் இசை நிறுவனம். எல்லாப் பாடல்களையும் இலவசமாகக் கேளுங்கள்.</p>`
    + linkList(`${a.name} Tamil songs`, tracks.map(trackLink))
    + linkList(`${a.name} albums`, albums.map(albumLink))
    + `</main>`
}
export function prerenderHome({ tracks = [], albums = [], artists = [] } = {}) {
  const artistItems = artists.map((a) => `<li><a href="/artist/${esc(slugify(a.name))}">${esc(a.name)} — Tamil music artist page</a></li>`)
  return `<main class="seo-prerender" id="seo-prerender">`
    + `<h1>Nandha Music — Tamil Devotional, Love &amp; Melody Songs</h1>`
    + `<p>Nandha Music is the official Tamil music label for devotional, love and melody songs. Stream Tamil songs free on Nandha Music.</p>`
    + linkList('Tamil songs on Nandha Music', tracks.map(trackLink))
    + linkList('Nandha Music albums', albums.map(albumLink))
    + linkList('Nandha Music artists', artistItems) + publicNavLinks()
    + `</main>`
}


// Static indexable routes (v1.2.18 re-audit): /discover, /epk and the
// legal pages used to serve the homepage title/canonical in raw HTML
// (duplicate-title + wrong canonical). Each now gets its own
// title/description/canonical + prerendered visible body + breadcrumb.
export const STATIC_PAGES = {
  '/discover': {
    title: 'Discover Tamil Songs | Nandha Music',
    description: 'Discover Tamil devotional, love and melody songs on Nandha Music — stream the full catalog free from the official Tamil music label.',
    heading: 'Discover Tamil Songs on Nandha Music',
    intro: 'Discover Tamil devotional, love and melody songs from Nandha Music, the official Tamil music label. Stream every song free.',
    catalog: true,
  },
  '/epk': {
    title: 'Press Kit | Nandha Music',
    description: 'Nandha Music press kit — bio, photos, streaming links and contact for the official Tamil music label.',
    heading: 'Nandha Music Press Kit',
    intro: 'Nandha Music is the official Tamil music label for devotional, love and melody songs. Press and playlist enquiries: officialnandhamusic@gmail.com.',
    catalog: true,
  },
  '/privacy': {
    title: 'Privacy Policy | Nandha Music',
    description: 'Nandha Music privacy policy — what the free Tamil music app collects, which services it uses, and how to download or delete your data.',
    heading: 'Privacy Policy',
    intro: 'The Nandha Music app is free, has no advertising trackers, and does not sell data. This page explains what is collected and which services the app uses.',
  },
  '/terms': {
    title: 'Terms & Conditions | Nandha Music',
    description: 'Nandha Music terms and conditions for streaming Tamil devotional, love and melody songs on the official label app.',
    heading: 'Terms & Conditions',
    intro: 'Terms for using Nandha Music, the official Tamil music label app for devotional, love and melody songs.',
  },
  '/cookies': {
    title: 'Cookie Policy | Nandha Music',
    description: 'Nandha Music cookie policy — the cookies and local storage the free Tamil music app uses, and how to control them.',
    heading: 'Cookie Policy',
    intro: 'How Nandha Music uses cookies and local storage. There are no advertising cookies.',
  },
  '/refund': {
    title: 'Refund Policy | Nandha Music',
    description: 'Nandha Music refund policy for the official Tamil music label app.',
    heading: 'Refund Policy',
    intro: 'Refund policy for Nandha Music, the official Tamil music label.',
  },
}
export function prerenderStaticPage(path, page, catalog = {}) {
  const lists = page.catalog
    ? linkList('Tamil songs on Nandha Music', (catalog.tracks || []).map(trackLink))
      + linkList('Nandha Music albums', (catalog.albums || []).map(albumLink))
    : ''
  return `<main class="seo-prerender" id="seo-prerender"><nav aria-label="Breadcrumb"><a href="/">Nandha Music home</a></nav>`
    + `<h1>${esc(page.heading)}</h1><p>${esc(page.intro)}</p>${lists}${publicNavLinks()}</main>`
}

function supabaseEnv(env) {
  const base = String(env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').replace(/\/+$/, '')
  const key = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || ''
  return base && key ? { base, key } : null
}
async function fetchRows(cfg, path) {
  const res = await fetch(`${cfg.base}/rest/v1/${path}`, { headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` } })
  if (!res.ok) throw new Error(String(res.status))
  return res.json()
}
const TRACK_SELECT = 'id,slug,title_en,title_ta,artist_id,album_id,composer,lyricist,genre,language,duration_sec,cover_url,status,release_date,scheduled_at'
const ALBUM_SELECT = 'id,title_en,title_ta,artist_id,cover_url,status,release_date,genre'
async function releasedTracks(cfg, today, nowMs) {
  const rows = await fetchRows(cfg, `tracks?select=${TRACK_SELECT}&status=eq.published&limit=1000`)
  return rows.filter((t) => t.slug && released(t, today, nowMs))
}
async function catalogPage(cfg, kind, slug) {
  const today = istToday(), nowMs = Date.now()
  if (kind === 'track') {
    const rows = await fetchRows(cfg, `tracks?select=${TRACK_SELECT}&slug=eq.${encodeURIComponent(slug)}&status=eq.published&limit=1`)
    const t = rows[0]; if (!t || !released(t, today, nowMs)) return null
    const [albums, artists, lyricRows, moreTracks] = await Promise.all([
      t.album_id ? fetchRows(cfg, `albums?select=${ALBUM_SELECT}&id=eq.${encodeURIComponent(t.album_id)}&limit=1`) : [],
      t.artist_id ? fetchRows(cfg, `artists?select=id,name&limit=1000`) : [],
      fetchRows(cfg, `lyrics?select=lang,lines&track_id=eq.${encodeURIComponent(t.id)}&lang=eq.ta&limit=1`).catch(() => []),
      releasedTracks(cfg, today, nowMs).catch(() => []),
    ])
    const album = albums[0] && released(albums[0], today, nowMs) ? albums[0] : null
    const artistName = artists.find((a) => a.id === t.artist_id)?.name || BRAND
    const name = t.title_en || t.title_ta || slug
    return {
      title: brandTitle(name), description: trackDescription(t, name), url: `${SITE}/track/${t.slug}`,
      image: t.cover_url || undefined, type: 'music.song',
      jsonLd: [trackJsonLd(t, { album, artistName }),
        breadcrumbJsonLd([['Nandha Music', '/'], [artistName, `/artist/${slugify(artistName)}`], [name, `/track/${t.slug}`]])],
      bodyHtml: prerenderTrack(t, { album, artistName, lyrics: lyricLines(lyricRows[0]), moreTracks }),
    }
  }
  if (kind === 'album') {
    const rows = await fetchRows(cfg, `albums?select=${ALBUM_SELECT}&limit=1000`)
    const al = rows.find((r) => slugify(r.title_en) === slug && released(r, today, nowMs)); if (!al) return null
    const [trackRows, artists] = await Promise.all([
      fetchRows(cfg, `tracks?select=${TRACK_SELECT}&album_id=eq.${encodeURIComponent(al.id)}&status=eq.published&limit=1000`).catch(() => []),
      fetchRows(cfg, 'artists?select=id,name&limit=1000').catch(() => []),
    ])
    const tracks = trackRows.filter((t) => t.slug && released(t, today, nowMs))
    const artistName = artists.find((a) => a.id === al.artist_id)?.name || BRAND
    const name = al.title_en || al.title_ta || slug
    const year = al.release_date ? ` (${String(al.release_date).slice(0, 4)})` : ''
    return {
      title: brandTitle(name),
      description: `Listen to the ${name} album${year} on Nandha Music — ${al.genre || 'Tamil'} devotional, love and melody songs from the official Nandha Music label.`,
      url: `${SITE}/album/${slug}`, image: al.cover_url || undefined, type: 'music.album',
      jsonLd: [albumJsonLd(al, { tracks, artistName }),
        breadcrumbJsonLd([['Nandha Music', '/'], [artistName, `/artist/${slugify(artistName)}`], [name, `/album/${slug}`]])],
      bodyHtml: prerenderAlbum(al, { tracks, artistName, otherAlbums: rows.filter((r) => slugify(r.title_en) && released(r, today, nowMs)) }),
    }
  }
  const rows = await fetchRows(cfg, 'artists?select=id,name&limit=1000')
  const a = rows.find((r) => slugify(r.name) === slug); if (!a) return null
  const [trackRows, albumRows] = await Promise.all([
    fetchRows(cfg, `tracks?select=${TRACK_SELECT}&artist_id=eq.${encodeURIComponent(a.id)}&status=eq.published&limit=1000`).catch(() => []),
    fetchRows(cfg, `albums?select=${ALBUM_SELECT}&artist_id=eq.${encodeURIComponent(a.id)}&limit=1000`).catch(() => []),
  ])
  const tracks = trackRows.filter((t) => t.slug && released(t, today, nowMs))
  const albums = albumRows.filter((al) => slugify(al.title_en) && released(al, today, nowMs))
  return {
    title: brandTitle(a.name),
    description: `${a.name} — Tamil devotional, love and melody songs on Nandha Music, the official Tamil music label. Stream the full catalog free.`,
    url: `${SITE}/artist/${slug}`, type: 'profile',
    jsonLd: [artistJsonLd(a, { tracks, albums }),
      breadcrumbJsonLd([['Nandha Music', '/'], [a.name, `/artist/${slug}`]])],
    bodyHtml: prerenderArtist(a, { tracks, albums }),
  }
}
async function homePage(cfg) {
  const today = istToday(), nowMs = Date.now()
  const [tracks, albumRows, artists] = await Promise.all([
    releasedTracks(cfg, today, nowMs),
    fetchRows(cfg, `albums?select=${ALBUM_SELECT}&limit=1000`),
    fetchRows(cfg, 'artists?select=id,name&limit=1000'),
  ])
  const albums = albumRows.filter((al) => slugify(al.title_en) && released(al, today, nowMs))
  return { bodyHtml: prerenderHome({ tracks, albums, artists: artists.filter((a) => slugify(a.name)) }), catalog: { tracks, albums } }
}
async function shellResponse(context, url, transform, cacheControl) {
  const shell = await context.env.ASSETS.fetch(new URL('/index.html', url))
  const headers = new Headers(shell.headers)
  headers.set('content-type', 'text/html; charset=utf-8'); headers.set('cache-control', cacheControl)
  return new Response(transform(await shell.text()), { status: 200, headers })
}
// v1.2.35 Lighthouse document-latency (root doc 940ms, 16 Dec 2026):
// home/static/detail/sitemap prerender did 3 Supabase fetches on EVERY
// request; cache-control alone does not edge-cache a Pages Function
// response. Cache API store, 300s (same freshness the header already
// promised), GET only, public prerender routes only — never /api,
// /admin or noindex/app routes. Catalog edits show within 5 min.
export function isEdgeCacheable(pathname) {
  return pathname === '/' || pathname === '/sitemap.xml'
    || Boolean(STATIC_PAGES[pathname.replace(/\/$/, '')])
    || /^\/(track|album|artist)\/[^/]+\/?$/.test(pathname)
}
// v1.2.45: query-normalized cache key — bot cache-busting (?x=random) cannot force repeat DB subrequests; SEO meta/prerender never depends on the query string. export function edgeCacheKey(request, buildId = '') { const u = new URL(request.url); return u.origin + u.pathname + (buildId ? `?build=${buildId}` : '') } export async function onRequest(context) {
  export function edgeCacheKey(request, buildId = '') { const u = new URL(request.url); return u.origin + u.pathname + (buildId ? `?build=${buildId}` : '') } export async function onRequest(context) { const reqUrl = new URL(context.request.url)
  const cacheable = (context.request.method === 'GET' || context.request.method === 'HEAD') && isEdgeCacheable(reqUrl.pathname)
  const edgeCache = cacheable && typeof caches !== 'undefined' ? caches.default : null
  // Gap-fix gate: cache key carries the deployed build id, so a new
  // deploy never serves a stale shell referencing deleted chunks.
  let buildId = ''
  if (edgeCache) {
    try {
      const v = await context.env.ASSETS.fetch(new URL('/version.json', reqUrl))
      buildId = (await v.json())?.buildId || ''
    } catch { buildId = '' }
  }
  if (edgeCache) {
    const hit = await edgeCache.match(edgeCacheKey(context.request, buildId)).catch(() => null)
    if (hit) return withZapHeaders(hit, reqUrl.pathname === '/sitemap.xml')
  }
  const res = withZapHeaders(await handleRequest(context), reqUrl.pathname === '/sitemap.xml')
  if (edgeCache && (res.status === 200 || res.status === 404)) {
    const sh = new Headers(res.headers); sh.set('cache-control', 'public, max-age=300'); sh.delete('pragma'); sh.delete('expires'); const put = edgeCache.put(edgeCacheKey(context.request, buildId), new Response(res.clone().body, { status: res.status, headers: sh })).catch(() => {})
    if (typeof context.waitUntil === 'function') context.waitUntil(put)
  }
  return res
}
// Gap-fix gate: middleware sitemap Response bypasses public/_headers,
// so security headers must be set here (ZAP 10021/10035/10055/90004).
export function sitemapHeaders(cacheControl) {
  return {
    'content-type': 'application/xml; charset=utf-8',
    'cache-control': NO_STORE, 'pragma': 'no-cache', 'expires': '0',
    'x-content-type-options': 'nosniff',
    'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
    'content-security-policy': "default-src 'none'; sandbox",
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
    // Sitemap XML loads no subresources, so require-corp is safe here
    // header, require-corp would block cover images. ZAP 90004 warn
    // stays visible; playback/covers verified with credentialless.
    'cross-origin-embedder-policy': 'require-corp',
    'x-permitted-cross-domain-policies': 'none',
  }
}
async function handleRequest(context) {
  const url = new URL(context.request.url); const { pathname } = url
  const cfg = supabaseEnv(context.env || {})
  const alias = aliasTarget(pathname)
  if (alias) return Response.redirect(`${url.origin}${alias}`, 301)
  if (pathname === '/robots.txt') return context.env.ASSETS.fetch(new URL('/robots.txt', url)); if (pathname === '/sitemap.xml') {
    try {
      const [tracks, artists, albums] = await Promise.all([
        fetchRows(cfg, 'tracks?select=slug,status,release_date,scheduled_at,updated_at&status=eq.published&limit=1000'),
        fetchRows(cfg, 'artists?select=name,updated_at&limit=1000'),
        fetchRows(cfg, 'albums?select=title_en,status,release_date,updated_at&limit=1000')])
      return new Response(buildSitemapXml({ tracks, artists, albums }), { headers: sitemapHeaders(NO_STORE) })
    } catch { return new Response(buildSitemapXml({ tracks: [], artists: [], albums: [] }), { headers: sitemapHeaders(NO_STORE) }) }
  }
  if (pathname === '/' && cfg) {
    try {
      const home = await homePage(cfg)
      return await shellResponse(context, url, (html) => injectPrerender(html, home), NO_STORE)
    } catch { /* fall through to the plain shell */ }
  }
  const staticPage = STATIC_PAGES[pathname.replace(/\/$/, '')]
  if (staticPage) {
    try {
      const catalog = staticPage.catalog && cfg ? (await homePage(cfg)).catalog : {}
      const page = {
        title: staticPage.title, description: staticPage.description,
        url: `${SITE}${pathname.replace(/\/$/, '')}`, type: 'website',
        jsonLd: [breadcrumbJsonLd([['Nandha Music', '/'], [staticPage.heading, pathname.replace(/\/$/, '')]])],
        bodyHtml: prerenderStaticPage(pathname, staticPage, catalog),
      }
      return await shellResponse(context, url,
        (html) => injectPrerender(injectMeta(html, page), page), NO_STORE)
    } catch { /* fall through to the plain shell */ }
  }
  const detail = pathname.match(/^\/(track|album|artist)\/([^/]+)\/?$/)
  if (detail && cfg) {
    try {
      const page = await catalogPage(cfg, detail[1], decodeURIComponent(detail[2]))
      if (!page) { try { const shell = await context.env.ASSETS.fetch(new URL('/index.html', url)); const headers = new Headers(shell.headers); headers.set('content-type', 'text/html; charset=utf-8'); headers.set('cache-control', 'public, max-age=60'); return new Response(shell.body, { status: 404, headers }) } catch { return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } }) } } if (page) {
        return await shellResponse(context, url,
          (html) => injectPrerender(injectMeta(html, page), page), NO_STORE)
      }
    } catch { /* fall through */ }
  }
  if (isNoindexRoute(pathname) && !pathname.startsWith('/api/')) {
    try {
      const shell = await context.env.ASSETS.fetch(new URL('/index.html', url))
      const headers = new Headers(shell.headers)
      headers.set('content-type', 'text/html; charset=utf-8'); headers.set('cache-control', 'public, max-age=60')
      headers.set('x-robots-tag', 'noindex, nofollow')
      return new Response(injectNoindex(await shell.text()), { status: 200, headers })
    } catch { /* fall through */ }
  }
  if (pathname.startsWith('/api/') || isKnownRoute(pathname)) return context.next()
  const last = pathname.split('/').pop() || ''
  if (last.includes('.')) {
    const res = await context.next(); const type = res.headers.get('content-type') || ''
    if (res.status === 200 && !type.includes('text/html')) return res
    return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
  }
  try {
    const shell = await context.env.ASSETS.fetch(new URL('/index.html', url))
    const headers = new Headers(shell.headers)
    headers.set('content-type', 'text/html; charset=utf-8'); headers.set('cache-control', 'public, max-age=60')
    return new Response(shell.body, { status: 404, headers })
  } catch { return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } }) }
}

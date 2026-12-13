// SEO/speed P0 (v1.2.12): dynamic sitemap + per-route meta at the edge.
// v1.2.16 small-gap batch: brand-title dedupe, real sitemap lastmod,
// richer track meta + absolute og:image, noindex app routes, alias 301s.
const SITE = 'https://nandhamusic.pages.dev'
const BRAND = 'Nandha Music'
const KNOWN = [
  /^\/$/, /^\/(discover|search|library|liked|playlists|epk|profile|submit|settings|login|signup|press|artist|about|forgot-password|reset-password|privacy|terms|cookies|refund)\/?$/,
  /^\/(playlist|artist|album|track|mix)\/[^/]+\/?$/,
  /^\/admin(\/.*)?$/,
]
export function isKnownRoute(pathname) { return KNOWN.some((re) => re.test(pathname)) }
export function slugify(v) { return String(v || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '-').split('-').filter(Boolean).join('-') }
export function istToday(now = new Date()) { return new Date(now.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10) }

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

function released(row, today, nowMs) {
  if (row.status && row.status !== 'published') return false
  if (row.scheduled_at && new Date(row.scheduled_at).getTime() > nowMs) return false
  if (row.release_date && String(row.release_date).slice(0, 10) > today) return false
  return true
}
// lastmod = real significant change only (seo-sitemap skill): row
// updated_at, else release_date, else omitted — never fake "today".
function lastmodOf(row, today) {
  for (const v of [row.updated_at, row.release_date]) {
    const d = v ? String(v).slice(0, 10) : ''
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today) return d
  }
  return null
}
// Static pages last significantly changed with the 13 Dec 2026 SEO
// releases; bump this date only when their content really changes.
const STATIC_LASTMOD = '2026-12-13'
const STATIC = [['/', 'daily', '1.0'], ['/discover', 'weekly', '0.8'], ['/epk', 'monthly', '0.9'], ['/privacy', 'monthly', '0.3'], ['/terms', 'monthly', '0.3'], ['/cookies', 'monthly', '0.3'], ['/refund', 'monthly', '0.3']]
export function buildSitemapXml({ tracks = [], artists = [], albums = [] } = {}, now = new Date()) {
  const today = istToday(now); const urls = STATIC.map(([p, f, pr]) => [p, f, pr, STATIC_LASTMOD])
  for (const t of tracks) if (t.slug && released(t, today, now.getTime())) urls.push([`/track/${t.slug}`, 'weekly', '0.9', lastmodOf(t, today)])
  for (const a of artists) { const s = slugify(a.name); if (s) urls.push([`/artist/${s}`, 'weekly', '0.8', lastmodOf(a, today)]) }
  for (const al of albums) { const s = slugify(al.title_en); if (s && released(al, today, now.getTime())) urls.push([`/album/${s}`, 'weekly', '0.8', lastmodOf(al, today)]) }
  const seen = new Set()
  const body = urls.filter(([p]) => !seen.has(p) && seen.add(p)).map(([p, f, pr, lm]) => `  <url><loc>${SITE}${p}</loc>${lm ? `<lastmod>${lm}</lastmod>` : ''}<changefreq>${f}</changefreq><priority>${pr}</priority></url>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`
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
async function catalogMeta(cfg, kind, slug) {
  const today = istToday(), nowMs = Date.now()
  if (kind === 'track') {
    const rows = await fetchRows(cfg, `tracks?select=slug,title_en,title_ta,cover_url,status,release_date,scheduled_at,genre,language,composer,lyricist&slug=eq.${encodeURIComponent(slug)}&status=eq.published&limit=1`)
    const t = rows[0]; if (!t || !released(t, today, nowMs)) return null
    const name = t.title_en || t.title_ta || slug
    return { title: brandTitle(name), description: trackDescription(t, name), url: `${SITE}/track/${t.slug}`, image: t.cover_url || undefined, type: 'music.song' }
  }
  if (kind === 'album') {
    const rows = await fetchRows(cfg, 'albums?select=title_en,title_ta,cover_url,status,release_date,genre&limit=1000')
    const al = rows.find((r) => slugify(r.title_en) === slug && released(r, today, nowMs)); if (!al) return null
    const name = al.title_en || al.title_ta || slug
    const year = al.release_date ? ` (${String(al.release_date).slice(0, 4)})` : ''
    return { title: brandTitle(name), description: `Listen to the ${name} album${year} on Nandha Music — ${al.genre || 'Tamil'} devotional, love and melody songs from the official Nandha Music label.`, url: `${SITE}/album/${slug}`, image: al.cover_url || undefined, type: 'music.album' }
  }
  const rows = await fetchRows(cfg, 'artists?select=name&limit=1000')
  const a = rows.find((r) => slugify(r.name) === slug); if (!a) return null
  return { title: brandTitle(a.name), description: `${a.name} — Tamil devotional, love and melody songs on Nandha Music, the official Tamil music label. Stream the full catalog free.`, url: `${SITE}/artist/${slug}`, type: 'profile' }
}
export async function onRequest(context) {
  const url = new URL(context.request.url); const { pathname } = url
  const cfg = supabaseEnv(context.env || {})
  const alias = aliasTarget(pathname)
  if (alias) return Response.redirect(`${SITE}${alias}`, 301)
  if (pathname === '/sitemap.xml' && cfg) {
    try {
      const [tracks, artists, albums] = await Promise.all([
        fetchRows(cfg, 'tracks?select=slug,status,release_date,scheduled_at,updated_at&status=eq.published&limit=1000'),
        fetchRows(cfg, 'artists?select=name,updated_at&limit=1000'),
        fetchRows(cfg, 'albums?select=title_en,status,release_date,updated_at&limit=1000')])
      return new Response(buildSitemapXml({ tracks, artists, albums }), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } })
    } catch { return context.next() }
  }
  const detail = pathname.match(/^\/(track|album|artist)\/([^/]+)\/?$/)
  if (detail && cfg) {
    try {
      const meta = await catalogMeta(cfg, detail[1], decodeURIComponent(detail[2]))
      if (meta) {
        const shell = await context.env.ASSETS.fetch(new URL('/index.html', url))
        const headers = new Headers(shell.headers)
        headers.set('content-type', 'text/html; charset=utf-8'); headers.set('cache-control', 'public, max-age=300')
        return new Response(injectMeta(await shell.text(), meta), { status: 200, headers })
      }
    } catch { /* fall through */ }
  }
  if (isNoindexRoute(pathname) && !pathname.startsWith('/api/')) {
    try {
      const shell = await context.env.ASSETS.fetch(new URL('/index.html', url))
      const headers = new Headers(shell.headers)
      headers.set('content-type', 'text/html; charset=utf-8'); headers.set('cache-control', 'no-cache')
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
    headers.set('content-type', 'text/html; charset=utf-8'); headers.set('cache-control', 'no-cache')
    return new Response(shell.body, { status: 404, headers })
  } catch { return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } }) }
}

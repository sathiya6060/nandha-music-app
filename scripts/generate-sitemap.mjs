// Build-time sitemap: static routes always; track/artist/album URLs
// only when Supabase env is present at build (deploy), filtered to
// published + released (IST) so future releases never leak into the
// sitemap. Without env (CI/local) the committed static sitemap stays.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const SITE = 'https://nandhamusic.pages.dev'
// /search is an app route (noindex since v1.2.16) — never in sitemap.
const STATIC_LASTMOD = '2026-12-13'
const STATIC = [['/', 'daily', '1.0'], ['/discover', 'weekly', '0.8'], ['/epk', 'monthly', '0.9'], ['/privacy', 'monthly', '0.3'], ['/terms', 'monthly', '0.3'], ['/cookies', 'monthly', '0.3'], ['/refund', 'monthly', '0.3']]
export function slugify(v) {
  return String(v || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '-').split('-').filter(Boolean).join('-')
}
export function istToday(now = new Date()) {
  return new Date(now.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10)
}
function released(row, today, nowMs) {
  if (row.status && row.status !== 'published') return false
  if (row.scheduled_at && new Date(row.scheduled_at).getTime() > nowMs) return false
  if (row.release_date && String(row.release_date).slice(0, 10) > today) return false
  return true
}
function lastmodOf(row, today) {
  for (const v of [row.updated_at, row.release_date]) {
    const d = v ? String(v).slice(0, 10) : ''
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today) return d
  }
  return null
}
export function buildSitemapXml({ tracks = [], artists = [], albums = [] } = {}, now = new Date()) {
  const today = istToday(now)
  const urls = STATIC.map(([p, f, pr]) => [p, f, pr, STATIC_LASTMOD])
  for (const t of tracks) if (t.slug && released(t, today, now.getTime())) urls.push([`/track/${t.slug}`, 'weekly', '0.9', lastmodOf(t, today)])
  for (const a of artists) { const s = slugify(a.name); if (s) urls.push([`/artist/${s}`, 'weekly', '0.8', lastmodOf(a, today)]) }
  for (const al of albums) { const s = slugify(al.title_en); if (s && released(al, today, now.getTime())) urls.push([`/album/${s}`, 'weekly', '0.8', lastmodOf(al, today)]) }
  const seen = new Set()
  const body = urls.filter(([p]) => !seen.has(p) && seen.add(p))
    .map(([p, f, pr, lm]) => `  <url><loc>${SITE}${p}</loc>${lm ? `<lastmod>${lm}</lastmod>` : ''}<changefreq>${f}</changefreq><priority>${pr}</priority></url>`)
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`
}
async function fetchRows(base, key, path) {
  const res = await fetch(`${base}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
  if (!res.ok) throw new Error(`${path} ${res.status}`)
  return res.json()
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let base = process.env.VITE_SUPABASE_URL || ''
  while (base.endsWith('/')) base = base.slice(0, -1)
  const key = process.env.VITE_SUPABASE_ANON_KEY || ''
  if (!base || !key) {
    console.log('[sitemap] no Supabase env — keeping static sitemap')
  } else {
    try {
      const [tracks, artists, albums] = await Promise.all([
        fetchRows(base, key, 'tracks?select=slug,status,release_date,scheduled_at,updated_at&status=eq.published&limit=1000'),
        fetchRows(base, key, 'artists?select=name,updated_at&limit=1000'),
        fetchRows(base, key, 'albums?select=title_en,status,release_date,updated_at&limit=1000'),
      ])
      writeFileSync(new URL('../public/sitemap.xml', import.meta.url), buildSitemapXml({ tracks, artists, albums }))
      console.log('[sitemap] generated')
    } catch {
      console.log('[sitemap] generation failed — keeping static sitemap')
    }
  }
}

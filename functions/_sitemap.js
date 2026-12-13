// Shared sitemap builder: edge middleware (dynamic) and the
// build-time generator (scripts/generate-sitemap.mjs) must produce
// identical XML, so the logic lives once here (Sonar duplication gate).
export const SITE = 'https://nandhamusic.pages.dev'
export function slugify(v) { return String(v || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '-').split('-').filter(Boolean).join('-') }
export function istToday(now = new Date()) { return new Date(now.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10) }
export function released(row, today, nowMs) {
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
// /search is an app route (noindex since v1.2.16) — never listed.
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

// Build-time sitemap: static routes always; track/artist/album URLs
// only when Supabase env is present at build (deploy), filtered to
// published + released (IST) so future releases never leak into the
// sitemap. Without env (CI/local) the committed static sitemap stays.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { buildSitemapXml, slugify, istToday } from '../functions/_sitemap.js'
export { buildSitemapXml, slugify, istToday }
async function fetchRows(base, key, path) {
  const res = await fetch(`${base}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5000) })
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
  // Fetch sockets can keep the process alive after a failed/timed-out
  // sitemap fetch (CI e2e webServer timeout) — exit explicitly.
  process.exit(0)
}
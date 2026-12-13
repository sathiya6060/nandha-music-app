import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { rankServerResults, pickSuggestions } from '../serverSearch.js'
import { mapPlaylist, kolkataDateKey } from '../catalog/catalogMappers.js'
import { getSongOfTheDayFrom } from '../catalog/catalogDiscovery.js'
import { isKnownRoute } from '../../../functions/_middleware.js'
import { buildSitemapXml } from '../../../scripts/generate-sitemap.mjs'

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const future = { id: '1', slug: 'future', title_en: 'Future', status: 'published', release_date: '2999-01-01', plays: 9, rank: 100 }
const past = { id: '2', slug: 'past', title_en: 'Past', status: 'published', release_date: '2020-01-01', plays: 1, rank: 90 }

describe('v1.2.11 batch', () => {
  it('workflow security: token scoped, wrangler pinned, rollback --fail, no cat out.json', () => {
    const deploy = read('../../../.github/workflows/deploy.yml')
    const jobEnv = deploy.slice(deploy.indexOf('environment: production'), deploy.indexOf('steps:')); expect(jobEnv).not.toContain('CLOUDFLARE_API_TOKEN')
    expect(deploy).toContain('wrangler@4.54.0')
    expect(deploy).toContain('curl --fail -sS -X POST')
    expect(read('../../../.github/workflows/publish-scheduled.yml')).not.toContain('cat out.json')
  })
  it('server search drops future-dated published rows', () => {
    expect(rankServerResults([future, past]).map((t) => t.slug)).toEqual(['past'])
    expect(pickSuggestions([future], []).length).toBe(0)
  })
  it('curated playlist trackIds drop future/unpublished, admin keeps', () => {
    const tracks = new Map([['a', { id: 'a', status: 'published', releaseDate: '2999-01-01' }], ['b', { id: 'b', status: 'published', releaseDate: '2020-01-01' }], ['c', { id: 'c', status: 'draft' }]])
    const row = { id: 'p', playlist_tracks: [{ track_id: 'a' }, { track_id: 'b' }, { track_id: 'c' }] }
    expect(mapPlaylist(row, tracks, { releasedOnly: true }).trackIds).toEqual(['b'])
    expect(mapPlaylist(row, tracks).trackIds).toEqual(['a', 'b', 'c'])
  })
  it('Artist albums gated + page titles + privacy + selection', () => {
    expect(read('../../pages/Artist.jsx')).toContain("al.status === 'published' && isReleased(al)")
    for (const f of ['Home', 'Liked', 'Playlists', 'Login', 'ForgotPassword', 'ResetPassword', 'MixPage']) {
      expect(read(`../../pages/${f}.jsx`)).toContain('setPageMeta')
    }
    expect(read('../../pages/legal/Privacy.jsx')).toContain('Searches with no results')
    expect(read('../../pages/legal/Privacy.jsx')).toContain('deleted after 90 days')
    expect(read('../../styles/theme.css')).toContain('::selection { background: var(--gold)')
  })
  it('Song of the Day flips at IST midnight, override key is IST date', () => {
    // 2026-12-11T18:29Z = 23:59 IST Dec 11; 18:31Z = 00:01 IST Dec 12
    expect(kolkataDateKey(new Date('2026-12-11T18:29:00Z'))).toBe('2026-12-11')
    expect(kolkataDateKey(new Date('2026-12-11T18:31:00Z'))).toBe('2026-12-12')
    const list = [{ id: 'x', status: 'published', genre: 'Devotional' }, { id: 'y', status: 'published', genre: 'Devotional' }]
    const pick = getSongOfTheDayFrom(list, new Date('2026-12-11T18:31:00Z'), { date: '2026-12-12', trackId: 'y' })
    expect(pick.id).toBe('y')
  })
  it('soft-404 known routes', () => {
    for (const p of ['/', '/discover', '/track/abc', '/artist/nandha-music', '/admin/tracks', '/mix/daily']) expect(isKnownRoute(p)).toBe(true)
    // Router is case-insensitive: /Library renders, so it must not 404.
    for (const p of ['/Library', '/Admin/Tracks', '/TRACK/abc']) expect(isKnownRoute(p)).toBe(true)
    for (const p of ['/nope', '/track', '/unknown/deep', '/assets/missing.js']) expect(isKnownRoute(p)).toBe(false)
  })
  it('sitemap generator filters future/draft', () => {
    const xml = buildSitemapXml({
      tracks: [{ slug: 'ok', status: 'published', release_date: '2020-01-01' }, { slug: 'future', status: 'published', release_date: '2999-01-01' }],
      artists: [{ name: 'Nandha Music' }],
      albums: [{ title_en: 'Annamalaiyar', status: 'published', release_date: '2020-01-01' }, { title_en: 'Draft Alb', status: 'draft' }],
    }, new Date('2026-12-12T00:00:00Z'))
    expect(xml).toContain('/track/ok'); expect(xml).not.toContain('/track/future')
    expect(xml).toContain('/artist/nandha-music'); expect(xml).toContain('/album/annamalaiyar')
    expect(xml).not.toContain('draft-alb')
  })
  it('preview/orphan/409 + delete pagination + migration 035 wired', () => {
    const edge = read('../../../supabase/functions/get-audio-url/index.ts')
    expect(edge).toContain('make-preview'); expect(edge).toContain('delete-orphan'); expect(edge).toContain('cutMp3Preview')
    expect(read('../admin/adminUploads.js')).toContain('slug-in-use')
    expect(read('../admin/adminTracks.js')).toContain('cleanupOrphan')
    expect(read('../admin/adminTracks.js')).toContain('makePreviewClipOnServer')
    expect(read('../../../supabase/functions/delete-account/index.ts')).toContain('continuation-token')
    const mig = read('../../../supabase/migrations/035_search_release_gate_and_misses_retention.sql')
    expect(mig).toContain('cleanup_search_misses'); expect(mig).toContain("interval '90 days'")
    expect(mig.match(/Asia\/Kolkata/g).length).toBeGreaterThanOrEqual(2)
  })
})

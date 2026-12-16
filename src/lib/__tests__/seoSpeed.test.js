import { describe, it, expect } from 'vitest'
import { buildSitemapXml, injectMeta, isKnownRoute, isEdgeCacheable } from '../../../functions/_middleware.js'
describe('SEO speed P0 v1.2.12', () => {
  it('sitemap includes released catalog, excludes future/draft/search', () => {
    const xml = buildSitemapXml({ tracks: [{ slug: 'vaazhvinil', status: 'published', release_date: '2020-01-01' }, { slug: 'future', status: 'published', release_date: '2999-01-01' }], artists: [{ name: 'Nandha Music' }], albums: [{ title_en: 'Annamalaiyar', status: 'published', release_date: '2020-01-01' }] })
    expect(xml).toContain('/track/vaazhvinil'); expect(xml).toContain('/artist/nandha-music'); expect(xml).toContain('/album/annamalaiyar')
    expect(xml).not.toContain('future'); expect(xml).not.toContain('/search')
  })
  it('injectMeta sets per-route title/canonical/og', () => {
    const html = '<title>Home</title><meta name="description" content="x" /><meta property="og:title" content="x" /><meta property="og:description" content="x" /><meta property="og:type" content="website" /><meta property="og:url" content="x" /><meta property="og:image" content="x" /><meta name="twitter:title" content="x" /><meta name="twitter:description" content="x" /><meta name="twitter:image" content="x" /><link rel="canonical" href="x" />'
    const out = injectMeta(html, { title: 'Song | Nandha Music', description: 'Listen', url: 'https://nandhamusic.pages.dev/track/song', type: 'music.song' })
    expect(out).toContain('<title>Song | Nandha Music</title>'); expect(out).toContain('music.song'); expect(out).toContain('/track/song')
  })
  it('known routes unchanged', () => { expect(isKnownRoute('/track/x')).toBe(true); expect(isKnownRoute('/nope')).toBe(false) })
})

describe('edge cache routes v1.2.35 (document latency)', () => {
  it('prerender routes cacheable, app/api/admin never', () => {
    for (const ok of ['/', '/sitemap.xml', '/discover', '/epk/', '/track/x', '/album/y', '/artist/z']) expect(isEdgeCacheable(ok)).toBe(true)
    for (const no of ['/api/csp-report', '/admin', '/login', '/library', '/search', '/profile', '/playlist/x']) expect(isEdgeCacheable(no)).toBe(false)
  })
})

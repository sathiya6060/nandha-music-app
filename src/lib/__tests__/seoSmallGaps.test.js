// v1.2.16 small SEO gap batch (13 Dec 2026 gap audit, skills.sh
// Addy seo + AgriciDaniel seo-sitemap checklists): duplicate titles,
// fake sitemap lastmod, short track meta, homepage H1, indexable app
// routes, JS-only alias redirects, fallback sitemap /search, empty alt.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  brandTitle, absoluteImage, trackDescription, buildSitemapXml,
  injectMeta, injectNoindex, isNoindexRoute, aliasTarget,
} from '../../../functions/_middleware.js'
import { buildSitemapXml as buildFallbackXml } from '../../../scripts/generate-sitemap.mjs'

const home = readFileSync(fileURLToPath(new URL('../../pages/Home.jsx', import.meta.url)), 'utf8')

describe('SEO small gaps v1.2.16', () => {
  it('brandTitle never repeats the brand', () => {
    expect(brandTitle('Nandha Music')).toBe('Nandha Music')
    expect(brandTitle('அண்ணாமலையார் — Nandha Music')).toBe('அண்ணாமலையார் | Nandha Music')
    expect(brandTitle('Vaazhvinil Orumurayenum')).toBe('Vaazhvinil Orumurayenum | Nandha Music')
  })

  it('sitemap lastmod is the real change date, never fake today', () => {
    const now = new Date('2026-12-13T10:00:00Z')
    const xml = buildSitemapXml({
      tracks: [
        { slug: 'a', status: 'published', release_date: '2026-06-19', updated_at: '2026-11-02T05:00:00Z' },
        { slug: 'b', status: 'published', release_date: '2026-10-29' },
        { slug: 'c', status: 'published' },
      ],
      artists: [{ name: 'Nandha Music', updated_at: '2026-12-01T00:00:00Z' }],
      albums: [{ title_en: 'Annamalaiyar', status: 'published', release_date: '2026-12-01' }],
    }, now)
    expect(xml).toContain('<loc>https://nandhamusic.pages.dev/track/a</loc><lastmod>2026-11-02</lastmod>')
    expect(xml).toContain('<loc>https://nandhamusic.pages.dev/track/b</loc><lastmod>2026-10-29</lastmod>')
    expect(xml).toContain('<loc>https://nandhamusic.pages.dev/track/c</loc><changefreq>')
    expect(xml).toContain('<loc>https://nandhamusic.pages.dev/artist/nandha-music</loc><lastmod>2026-12-01</lastmod>')
    expect(xml).not.toContain('/search')
    expect(buildFallbackXml({ tracks: [{ slug: 'a', status: 'published', release_date: '2026-06-19' }] }, now))
      .toContain('<lastmod>2026-06-19</lastmod>')
    expect(buildFallbackXml({}, now)).not.toContain('/search')
  })

  it('track description is richer and og:image absolute without wrong size hints', () => {
    const desc = trackDescription(
      { genre: 'Devotional', composer: 'Siddha Guruji', release_date: '2026-06-19' },
      'Marakka Mudiyuma',
    )
    expect(desc.length).toBeGreaterThan(120)
    expect(desc).toContain('Devotional'); expect(desc).toContain('Siddha Guruji'); expect(desc).toContain('2026')
    expect(absoluteImage('/assets/cover.jpg')).toBe('https://nandhamusic.pages.dev/assets/cover.jpg')
    expect(absoluteImage('covers/x.jpg')).toBe('https://nandhamusic.pages.dev/covers/x.jpg')
    expect(absoluteImage('https://cdn.example.com/x.jpg')).toBe('https://cdn.example.com/x.jpg')
    const shell = '<title>x</title><meta name="description" content="x" /><meta property="og:title" content="x" /><meta property="og:description" content="x" /><meta property="og:type" content="website" /><meta property="og:url" content="x" /><meta property="og:image" content="x" /><meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" /><meta property="og:image:alt" content="x" /><meta name="twitter:title" content="x" /><meta name="twitter:description" content="x" /><meta name="twitter:image" content="x" /><meta name="twitter:image:alt" content="x" /><link rel="canonical" href="x" />'
    const out = injectMeta(shell, { title: 'Song | Nandha Music', description: desc, url: 'https://nandhamusic.pages.dev/track/song', image: '/assets/cover.jpg', type: 'music.song' })
    expect(out).toContain('content="https://nandhamusic.pages.dev/assets/cover.jpg"')
    expect(out).not.toContain('og:image:width'); expect(out).not.toContain('og:image:height')
  })

  it('app routes are noindex, public routes are not', () => {
    for (const p of ['/search', '/library', '/liked', '/playlists', '/playlist/abc', '/mix/abc', '/profile', '/submit', '/settings', '/login', '/forgot-password', '/reset-password']) {
      expect(isNoindexRoute(p), p).toBe(true)
    }
    for (const p of ['/', '/discover', '/epk', '/privacy', '/terms', '/cookies', '/refund', '/track/x', '/artist/x', '/album/x']) {
      expect(isNoindexRoute(p), p).toBe(false)
    }
    expect(injectNoindex('<meta name="description" content="x" />')).toContain('content="noindex, nofollow"')
  })

  it('alias routes 301 to their real destinations', () => {
    expect(aliasTarget('/signup')).toBe('/login?mode=signup')
    expect(aliasTarget('/press')).toBe('/epk')
    expect(aliasTarget('/artist')).toBe('/discover')
    expect(aliasTarget('/about')).toBe('/epk')
    expect(aliasTarget('/artist/nandha-music')).toBeNull()
    expect(aliasTarget('/')).toBeNull()
  })

  it('homepage H1 carries brand/keyword and Home images have alt text', () => {
    expect(home).toContain('<h1 className="sr-only">Nandha Music')
    expect(home).not.toContain('<h1 className="page-head__title">')
    expect(home).not.toContain('alt=""')
    expect(home).toContain('album cover`}')
    expect(home).toContain('photo`}')
  })
})

it('sitemap always serves XML, unknown detail slugs 404, prerenders link public pages', () => {
  const mw = readFileSync(fileURLToPath(new URL('../../../functions/_middleware.js', import.meta.url)), 'utf8')
  expect(mw).toContain("if (pathname === '/sitemap.xml') {")
  expect(mw).not.toContain("pathname === '/sitemap.xml' && cfg")
  expect(mw).toContain('buildSitemapXml({ tracks: [], artists: [], albums: [] })')
  expect(mw).toContain('function publicNavLinks()')
  expect(mw).toContain('href="/discover"')
  expect(mw).toContain('href="/epk"')
  expect(mw).toContain('href="/privacy"')
  expect(mw).toContain('href="/terms"')
  expect(mw).toContain('href="/cookies"')
  expect(mw).toContain('href="/refund"')
  expect(mw).toContain('${publicNavLinks()}')
  expect(mw).toContain('if (!page) {')
})

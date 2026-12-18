// SEO basics (P-M1/P-M2/P-M4/P-L1/P-L5, full audit batch 2) —
// static-file guards: the canonical link + site JSON-LD in
// index.html, lastmod + the static public routes in the sitemap,
// and the admin/auth Disallow lines in robots.txt.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const indexHtml = readFileSync(
  fileURLToPath(new URL('../../../index.html', import.meta.url)),
  'utf8',
)
const sitemap = readFileSync(
  fileURLToPath(new URL('../../../public/sitemap.xml', import.meta.url)),
  'utf8',
)
const robots = readFileSync(
  fileURLToPath(new URL('../../../public/robots.txt', import.meta.url)),
  'utf8',
)
const readme = readFileSync(
  fileURLToPath(new URL('../../../README.md', import.meta.url)),
  'utf8',
)

describe('SEO static files (full audit, batch 2)', () => {
  it('P-M1: index.html ships a self-referencing canonical for the home route', () => {
    expect(indexHtml).toContain(
      '<link rel="canonical" href="https://nandhamusic.pages.dev/" />',
    )
  })

  it('P-M4: index.html ships a valid MusicGroup JSON-LD block', () => {
    const match = indexHtml.match(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/,
    )
    expect(match).toBeTruthy()
    const jsonLd = JSON.parse(match[1])
    expect(jsonLd['@type']).toBe('MusicGroup')
    expect(jsonLd.name).toBe('Nandha Music')
    expect(jsonLd.url).toBe('https://nandhamusic.pages.dev/')
    expect(jsonLd.sameAs).toContain('https://www.instagram.com/nandhamusic.official')
    expect(jsonLd.sameAs).toContain('https://www.youtube.com/@officialnandhamusic')
  })

  // 13 Dec 2026: Google search showed the pages.dev host name
  // ("Cloudflare") + a generic globe instead of "Nandha Music" +
  // the orange N logo. WebSite JSON-LD carries the site name; the
  // favicon logo is square and larger than 48px (Google favicon
  // guideline), now declared with its explicit size.
  it('index.html ships WebSite JSON-LD naming the site Nandha Music', () => {
    const blocks = [...indexHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map(([, body]) => JSON.parse(body))
    const website = blocks.find((block) => block['@type'] === 'WebSite')
    expect(website).toBeTruthy()
    expect(website.name).toBe('Nandha Music')
    expect(website.url).toBe('https://nandhamusic.pages.dev/')
    expect(indexHtml).toContain('<meta property="og:site_name" content="Nandha Music" />')
  })

  it('favicon link points at the square orange N logo and manifest names the site', () => {
    expect(indexHtml).toContain(
      '<link rel="icon" type="image/png" sizes="1080x1080" href="/assets/nandha-logo.png" />',
    )
    // Google needs a multiple-of-48 favicon: 48 and 192 are declared too.
    expect(indexHtml).toContain('sizes="48x48" href="/assets/nandha-logo-48.png"')
    expect(indexHtml).toContain('sizes="192x192" href="/assets/nandha-logo-192.png"')
    const bytes = readFileSync(fileURLToPath(
      new URL('../../../public/assets/nandha-logo.png', import.meta.url),
    ))
    // PNG IHDR width/height are big-endian uint32 at bytes 16/20.
    // Square and larger than 48px: Google favicon guideline.
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1080, 1080])
    const manifest = JSON.parse(readFileSync(
      fileURLToPath(new URL('../../../public/manifest.webmanifest', import.meta.url)),
      'utf8',
    ))
    expect(manifest.name).toBe('Nandha Music')
    expect(manifest.short_name).toBe('Nandha Music')
    expect(manifest.icons.length).toBeGreaterThan(0)
    for (const icon of manifest.icons) expect(icon.src).toMatch(/^\/assets\/nandha-logo-(192|512)\.png$/) // v1.2.17 truthful sizes
  })

  it('P-L1: static sitemap URLs carry a real lastmod, catalog omits it', () => {
    // v1.2.16: lastmod must reflect a real change, never fake
    // freshness. The fallback file knows the static change date;
    // catalog dates live in the DB, so those entries omit lastmod.
    const urls = [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)]
    expect(urls.length).toBe(14)
    for (const [, block] of urls) {
      if (block.includes('/track/') || block.includes('/album/') || block.includes('/artist/')) {
        if (block.includes('<lastmod>')) expect(block).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/)
      } else {
        expect(block).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/)
      }
    }
  })

  // 10 Dec 2026 (sitemap stale): the sitemap used to hardcode the three
  // track slugs (and the private /library, /liked, /playlists pages).
  // It is static with no generator, so a renamed / unpublished /
  // deleted track left a 404 in it and a future-dated release could be
  // indexed early. It now lists exactly the static public routes.
  const STATIC_PUBLIC_ROUTES = ['/', '/discover', '/epk', '/privacy', '/terms', '/cookies', '/refund', '/track/marakka-mudiyuma', '/track/vaazhvinil-orumurayenum', '/track/malaiyoram-veesiya-kaatre', '/artist/nandha-music', '/album/annamalaiyar', '/album/marakka-mudiyuma', '/album/malaiyoram-veesiya-kaatre']

  it('fallback sitemap syncs with dynamic 14 URLs, no /search (v1.2.16)', () => {
    const locs = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, loc]) => loc)
    expect(locs.length).toBe(14); expect(locs.slice(0, 7)).toEqual(STATIC_PUBLIC_ROUTES.slice(0, 7).map((route) => `https://nandhamusic.pages.dev${route}`)); for (const loc of locs.slice(7)) expect(loc).toMatch(/^https:\/\/nandhamusic\.pages\.dev\/(track|album|artist)\/[a-z0-9-]+$/); expect(locs.join(' ')).not.toContain('/search')
  })

  it('the sitemap lists no private/noindex URLs', () => {
    expect(sitemap).not.toMatch(/\/(playlist|mix)\//)
    for (const route of ['/search', '/library', '/liked', '/playlists', '/profile', '/settings', '/submit', '/admin', '/login']) {
      expect(sitemap).not.toContain(`https://nandhamusic.pages.dev${route}<`)
    }
  })

  it('P-L5: robots.txt disallows admin only; auth routes are noindex', () => {
    // v1.2.16: noindexed routes must stay crawlable or Google never
    // sees the noindex tag. /admin/ stays disallowed (security).
    expect(robots).toMatch(/^Disallow: \/admin\/$/m)
    expect(robots).not.toMatch(/^Disallow: \/login$/m)
    expect(robots).not.toMatch(/^Disallow: \/reset-password$/m)
    expect(robots).not.toMatch(/^Disallow: \/forgot-password$/m)
    expect(robots).toContain('Sitemap: https://nandhamusic.pages.dev/sitemap.xml')
  })

  it('README and sitemap use only the live Pages domain', () => {
    expect(readme).toContain('https://nandhamusic.pages.dev')
    expect(readme).not.toContain('nandha-music.pages.dev')
    expect(readme).not.toContain('nandha-music.web.app')
    expect(sitemap).not.toContain('nandha-music.pages.dev')
    expect(sitemap).not.toContain('nandha-music.web.app')
  })

  it('route aliases and Threads handle are current (v1.2.10)', () => {
    const app = readFileSync(fileURLToPath(new URL('../../App.jsx', import.meta.url)), 'utf8')
    expect(app).toContain('path="/signup"')
    expect(app).toContain('to="/login?mode=signup"')
    expect(app).toContain('path="/press"')
    expect(app).toContain('path="/artist"')
    expect(app).toContain('path="/about"')
    expect(indexHtml).toContain('https://www.threads.com/@nandhamusic.official')
    expect(indexHtml).not.toContain('threads.com/@officialnandhamusic')
  })
})

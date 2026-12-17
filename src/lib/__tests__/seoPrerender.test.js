// v1.2.17 SEO batch: raw-HTML MusicRecording/MusicAlbum/BreadcrumbList
// JSON-LD, crawler-visible prerendered body (DB Tamil lyrics only),
// truthful manifest icons, complete MusicGroup sameAs, speed fixes
// (192px UI logo, deferred Sentry, eager Song-of-the-Day cover).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  MUSIC_GROUP_ID, isoDuration, isoDate, trackJsonLd, albumJsonLd,
  artistJsonLd, breadcrumbJsonLd, injectPrerender, lyricLines,
  prerenderTrack, prerenderAlbum, prerenderArtist, prerenderHome,
  STATIC_PAGES, prerenderStaticPage,
} from '../../../functions/_middleware.js'

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const indexHtml = read('../../../index.html')
const mainJsx = read('../../main.jsx')

const track = {
  slug: 'marakka-mudiyuma', title_en: 'Marakka Mudiyuma', title_ta: 'மறக்க முடியுமா?',
  composer: 'Siddha Guruji', lyricist: null, genre: 'Love', duration_sec: 254,
  cover_url: 'https://cdn.example.com/cover-800.jpg', release_date: null,
}
const album = { title_en: 'Marakka Mudiyuma', title_ta: 'மறக்க முடியுமா?', genre: null, cover_url: '/assets/vaazhvinil-cover.jpg', release_date: '2026-12-10' }

describe('SEO prerender + schema v1.2.17', () => {
  it('isoDuration / isoDate are strict, unknowns omitted', () => {
    expect(isoDuration(254)).toBe('PT4M14S')
    expect(isoDuration(3725)).toBe('PT1H2M5S')
    expect(isoDuration(0)).toBeNull(); expect(isoDuration(null)).toBeNull()
    expect(isoDate('2026-12-10')).toBe('2026-12-10')
    expect(isoDate('2026-13-40')).toBeNull(); expect(isoDate(null)).toBeNull()
  })

  it('MusicRecording JSON-LD: stable @ids, absolute urls, DB-true only', () => {
    const ld = trackJsonLd(track, { album, artistName: 'Nandha Music' })
    expect(ld['@type']).toBe('MusicRecording')
    expect(ld['@id']).toBe('https://nandhamusic.pages.dev/track/marakka-mudiyuma#recording')
    expect(ld.byArtist).toMatchObject({ '@type': 'MusicGroup', '@id': MUSIC_GROUP_ID, name: 'Nandha Music' })
    expect(ld.inAlbum.url).toBe('https://nandhamusic.pages.dev/album/marakka-mudiyuma')
    expect(ld.duration).toBe('PT4M14S')
    expect(ld.image).toBe('https://cdn.example.com/cover-800.jpg')
    expect(ld.composer.name).toBe('Siddha Guruji')
    expect(ld).not.toHaveProperty('datePublished') // DB null -> omitted, never faked
    expect(ld).not.toHaveProperty('lyricist')
    expect(JSON.parse(JSON.stringify(ld))).toEqual(ld)
  })

  it('MusicAlbum + artist JSON-LD carry true track/album lists', () => {
    const al = albumJsonLd(album, { tracks: [track], artistName: 'Nandha Music' })
    expect(al['@type']).toBe('MusicAlbum'); expect(al.numTracks).toBe(1)
    expect(al.track[0].url).toBe('https://nandhamusic.pages.dev/track/marakka-mudiyuma')
    expect(al.datePublished).toBe('2026-12-10')
    expect(al.image).toBe('https://nandhamusic.pages.dev/assets/vaazhvinil-cover.jpg')
    const ar = artistJsonLd({ name: 'Nandha Music' }, { tracks: [track], albums: [album] })
    expect(ar['@id']).toBe(MUSIC_GROUP_ID)
    expect(ar.sameAs).toContain('https://open.spotify.com/artist/13EYpk5XD5u1uAWQbQhrpv')
    expect(ar.sameAs).toContain('https://www.youtube.com/@officialnandhamusic')
    expect(ar.track).toHaveLength(1); expect(ar.album).toHaveLength(1)
  })

  it('BreadcrumbList is absolute and ordered', () => {
    const bc = breadcrumbJsonLd([['Nandha Music', '/'], ['Marakka Mudiyuma', '/track/marakka-mudiyuma']])
    expect(bc.itemListElement[1]).toEqual({
      '@type': 'ListItem', position: 2, name: 'Marakka Mudiyuma',
      item: 'https://nandhamusic.pages.dev/track/marakka-mudiyuma',
    })
  })

  it('prerendered track body: keyword early, credits, DB lyrics, links, escaped', () => {
    const html = prerenderTrack(track, {
      album, artistName: 'Nandha Music',
      lyrics: ['மறக்க முடியுமா <script>alert(1)</script>'],
      moreTracks: [track, { slug: 'vaazhvinil-orumurayenum', title_en: 'Vaazhvinil Orumurayenum' }],
    })
    expect(html).toContain('<h1>Marakka Mudiyuma | Nandha Music</h1>')
    expect(html.indexOf('Tamil')).toBeLessThan(600) // primary keyword in first words
    expect(html).toContain('Composed by Siddha Guruji')
    expect(html).toContain('lang="ta"')
    expect(html).not.toContain('<script>alert(1)</script>') // DB text escaped
    expect(html).toContain('href="/album/marakka-mudiyuma"')
    expect(html).toContain('Vaazhvinil Orumurayenum — Tamil song by Nandha Music')
    expect(html).not.toContain('href="/track/marakka-mudiyuma"') // no self link in more-list
    // No lyrics row -> no lyrics section, never invented
    expect(prerenderTrack(track, {})).not.toContain('Tamil lyrics</h2>')
  })

  it('prerendered album/artist/home bodies link descriptively', () => {
    expect(prerenderAlbum(album, { tracks: [track] })).toContain('Marakka Mudiyuma — Tamil song by Nandha Music')
    expect(prerenderArtist({ name: 'Nandha Music' }, { tracks: [track], albums: [album] }))
      .toContain('href="/album/marakka-mudiyuma"')
    const home = prerenderHome({ tracks: [track], albums: [album], artists: [{ name: 'Nandha Music' }] })
    expect(home).toContain('<h1>Nandha Music — Tamil Devotional, Love &amp; Melody Songs</h1>')
    expect(home).toContain('href="/track/marakka-mudiyuma"')
    expect(home).toContain('href="/artist/nandha-music"')
  })

  it('injectPrerender puts JSON-LD in head and body before #root', () => {
    const shell = '<head><title>x</title></head><body><div id="root"></div></body>'
    const out = injectPrerender(shell, {
      jsonLd: [trackJsonLd(track, {})],
      bodyHtml: '<main id="seo-prerender">hi</main>',
    })
    expect(out.indexOf('application/ld+json')).toBeLessThan(out.indexOf('</head>'))
    expect(out.indexOf('seo-prerender')).toBeLessThan(out.indexOf('id="root"'))
    expect(JSON.parse(out.match(/data-nandha-prerender>([\s\S]*?)<\/script>/)[1])['@type']).toBe('MusicRecording')
  })

  it('lyricLines shapes DB rows only', () => {
    expect(lyricLines({ lines: ['a', { text: 'b' }, { nope: 1 }, ''] })).toEqual(['a', 'b'])
    expect(lyricLines(null)).toEqual([])
  })

  it('manifest icons are real resized PNGs matching declared sizes', async () => {
    const manifest = JSON.parse(read('../../../public/manifest.webmanifest'))
    expect(manifest.icons.map((i) => i.sizes).sort()).toEqual(['192x192', '512x512'])
    // Icons are generated at build time (scripts/generate-icons.mjs,
    // gitignored) — generate in-memory from the source logo here.
    const { makeIconPng } = await import('../../../scripts/generate-icons.mjs')
    const source = readFileSync(fileURLToPath(new URL('../../../public/assets/nandha-logo.png', import.meta.url)))
    for (const icon of manifest.icons) {
      const size = Number(icon.sizes.split('x')[0])
      const bytes = makeIconPng(source, size)
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([size, size])
      expect(bytes.length).toBeLessThan(20_000)
    }
    // Favicon declaration stays the 1080px original
    expect(indexHtml).toContain('sizes="1080x1080" href="/assets/nandha-logo.png"')
  })

  it('homepage MusicGroup has @id + complete verified sameAs', () => {
    const blocks = [...indexHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map(([, body]) => JSON.parse(body))
    const group = blocks.find((b) => b['@type'] === 'MusicGroup')
    expect(group['@id']).toBe(MUSIC_GROUP_ID)
    for (const url of [
      'https://open.spotify.com/artist/13EYpk5XD5u1uAWQbQhrpv',
      'https://www.youtube.com/@officialnandhamusic',
      'https://www.instagram.com/nandhamusic.official',
      'https://www.facebook.com/profile.php?id=61596981507074',
      'https://www.threads.com/@nandhamusic.official',
    ]) expect(group.sameAs).toContain(url)
  })

  it('static indexable routes have own title/canonical body (v1.2.18)', () => {
    expect(Object.keys(STATIC_PAGES).sort()).toEqual(
      ['/cookies', '/discover', '/epk', '/privacy', '/refund', '/terms'])
    for (const [path, page] of Object.entries(STATIC_PAGES)) {
      expect(page.title, path).toContain('Nandha Music')
      expect(page.title, path).not.toBe('Nandha Music | Tamil Devotional, Love & Melody Songs')
      expect(page.description.length, path).toBeGreaterThan(60)
      const html = prerenderStaticPage(path, page, { tracks: [track], albums: [album] })
      expect(html).toContain(`<h1>${page.heading.replaceAll('&', '&amp;')}</h1>`)
      if (page.catalog) expect(html).toContain('href="/track/marakka-mudiyuma"')
    }
  })

  it('v1.2.19: album prerender has track credits + total time + other albums', () => {
    const html = prerenderAlbum(album, {
      tracks: [track], artistName: 'Nandha Music',
      otherAlbums: [album, { title_en: 'Annamalaiyar' }],
    })
    expect(html).toContain('Composed by Siddha Guruji')
    expect(html).toContain('Total playing time 4:14 across 1 song')
    expect(html).toContain('href="/album/annamalaiyar"')
    expect(html).not.toContain('More Nandha Music albums</h2><ul><li><a href="/album/marakka-mudiyuma"')
  })

  it('v1.2.19: artist prerender carries Tamil brand text', () => {
    const html = prerenderArtist({ name: 'Nandha Music' }, { tracks: [track], albums: [album] })
    expect(html).toContain('lang="ta"')
    expect(html).toContain('நந்தா மியூசிக்')
    expect(html).toContain('பக்தி')
  })

  it('v1.2.19 speed: lazy locales/Search/MobilePlayer, no admin CSS in shell', () => {
    const i18n = read('../i18n.js')
    expect(i18n).toContain("import('../locales/ta.js')")
    expect(i18n).toContain("import('../locales/hi.js')")
    expect(i18n).not.toContain("from '../locales/ta.js'")
    const app = read('../../App.jsx')
    expect(app).toContain("lazy(() => import('./pages/Search.jsx').catch((err) => {");expect(app).toContain('nm:search-chunk-retry');expect(read('../../styles/theme.css')).toMatch(/\.update-banner\s*\{[^}]*position:\s*relative/)
    expect(app).toContain("lazy(() => import('./player/MobilePlayer.jsx'))")
    expect(mainJsx).not.toContain("import './admin/admin.css'")
  })

  it('speed: prerender removed pre-mount, Sentry deferred, small UI logo', () => {
    expect(mainJsx).toContain("document.getElementById('seo-prerender')?.remove()")
    expect(mainJsx.indexOf('seo-prerender')).toBeLessThan(mainJsx.indexOf("createRoot(document.getElementById('root'))"))
    expect(mainJsx).toContain('requestIdleCallback')
    expect(mainJsx).not.toContain('void initMonitoring()\nwindow')
    expect(read('../../components/Logo.jsx')).toContain('/assets/nandha-logo-192.png')
    expect(read('../../pages/Home.jsx')).toContain('fetchPriority="high"')
  })
})

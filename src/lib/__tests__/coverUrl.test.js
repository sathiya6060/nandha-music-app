// M1 — cover variants: cards/player get the 800px WebP, OG keeps the original.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cardCoverUrl, ogCoverUrl, smallCoverUrl, normalizeCoverUrl } from '../coverUrl.js'

describe('cardCoverUrl', () => {
  it('maps the seeded 3000px JPG to its 800px WebP sibling', () => {
    expect(cardCoverUrl('/assets/vaazhvinil-cover.jpg')).toBe('/assets/vaazhvinil-cover-800.webp')
  })

  it('leaves .webp covers unchanged', () => {
    expect(cardCoverUrl('/assets/vaazhvinil-cover-800.webp')).toBe('/assets/vaazhvinil-cover-800.webp')
  })

  it('leaves Supabase covers-bucket URLs unchanged (already downscaled at upload)', () => {
    const url = 'https://example.supabase.co/storage/v1/object/public/covers/x-123.webp'
    expect(cardCoverUrl(url)).toBe(url)
  })

  it('returns null for a missing cover', () => {
    expect(cardCoverUrl(null)).toBeNull()
    expect(cardCoverUrl('')).toBeNull()
  })
})

describe('ogCoverUrl', () => {
  it('keeps the original full-size cover for OG/social', () => {
    expect(ogCoverUrl('/assets/vaazhvinil-cover.jpg')).toBe('/assets/vaazhvinil-cover.jpg')
    expect(ogCoverUrl(null)).toBeNull()
  })
})

describe('smallCoverUrl (400px upload-time variant, 16 Dec 2026)', () => {
  it('maps a -v2.webp cover to its -v2-400.webp sibling', () => {
    const url = 'https://x.supabase.co/storage/v1/object/public/covers/covers/song-123-v2.webp'
    expect(smallCoverUrl(url)).toBe('https://x.supabase.co/storage/v1/object/public/covers/covers/song-123-v2-400.webp')
  })
  it('leaves older covers unchanged (no sibling exists — never request a missing file)', () => {
    const url = 'https://x.supabase.co/storage/v1/object/public/covers/covers/song-123.webp'
    expect(smallCoverUrl(url)).toBe(url)
    expect(smallCoverUrl('/assets/vaazhvinil-cover-800.webp')).toBe('/assets/covers/vaazhvinil-orumurayenum-cover-400.webp')
  })
  it('returns null for a missing cover', () => {
    expect(smallCoverUrl(null)).toBeNull()
  })
})

describe('dead-host cover heal (21 Dec 2026 broken covers)', () => {
  it('rewrites old paused Supabase host to live host + current filename', () => {
    const dead = 'https://jswxpxowdylsdxhixnfp.supabase.co/storage/v1/object/public/covers/marakka-mudiyuma-800.jpg'
    expect(cardCoverUrl(dead)).toBe('https://qldhyzgpxuzpsymongvf.supabase.co/storage/v1/object/public/covers/marakka-mudiyuma-cover-800.jpg')
    expect(ogCoverUrl(dead)).toContain('qldhyzgpxuzpsymongvf.supabase.co')
    expect(normalizeCoverUrl(dead)).not.toContain('jswxpxowdylsdxhixnfp')
  })
  it('leaves live-host covers unchanged', () => {
    const live = 'https://qldhyzgpxuzpsymongvf.supabase.co/storage/v1/object/public/covers/marakka-mudiyuma-cover-800.jpg'
    expect(cardCoverUrl(live)).toBe(live)
  })
})

describe('pre-v2 live cover 400px variants (PageSpeed image delivery)', () => {
  const host = 'https://qldhyzgpxuzpsymongvf.supabase.co/storage/v1/object/public/covers'
  const cases = [
    [`${host}/marakka-mudiyuma-cover-800.jpg`, '/assets/covers/marakka-mudiyuma-cover-400.webp'],
    [`${host}/malaiyoram-veesiya-kaatre-cover-800.jpg`, '/assets/covers/malaiyoram-veesiya-kaatre-cover-400.webp'],
    [`${host}/covers/vaazhvinil-orumurayenum-1795860725160.webp`, '/assets/covers/vaazhvinil-orumurayenum-cover-400.webp'],
  ]
  it('maps every live cover to its shipped 400px WebP', () => {
    for (const [input, variant] of cases) expect(smallCoverUrl(input)).toBe(variant)
  })
  it('shipped variants are WebP and total under the 128KiB image budget', async () => {
    const { COVER_VARIANTS } = await import('../../../scripts/coverVariantsData.mjs')
    let total = 0
    for (const [, variant] of cases) {
      const buf = Buffer.from(COVER_VARIANTS[path.basename(variant)], 'base64')
      expect(buf.toString('ascii', 0, 4)).toBe('RIFF')
      expect(buf.toString('ascii', 8, 12)).toBe('WEBP')
      total += buf.length
    }
    expect(total).toBeLessThan(131072)
  })
  it('cards render coverSmall, not the 800px cover', () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
    const card = readFileSync(path.join(root, 'src/components/TrackCard.jsx'), 'utf8')
    const home = readFileSync(path.join(root, 'src/pages/Home.jsx'), 'utf8')
    expect(card).toContain('src={track.coverSmall || track.cover}')
    expect(home).toContain('src={song.coverSmall || song.cover}')
    expect(home).toContain('src={album.coverSmall || album.cover}')
    const bar = readFileSync(path.join(root, 'src/player/PlayerBar.jsx'), 'utf8')
    expect(bar).toContain('src={track.coverSmall || track.cover}')
    expect(bar).not.toContain('loading="lazy" width={800}')
  })
})

describe('coverUrl boundaries (Stryker weak-gate fix, 22 Dec 2026)', () => {
  it('non-string and falsy covers pass through exactly (null only for falsy)', () => {
    for (const fn of [normalizeCoverUrl, cardCoverUrl, smallCoverUrl, ogCoverUrl]) {
      expect(fn(null)).toBeNull()
      expect(fn(undefined)).toBeNull()
      expect(fn('')).toBeNull()
      expect(fn(0)).toBeNull()
      expect(fn(false)).toBeNull()
      expect(fn(123)).toBe(123)
      expect(fn(true)).toBe(true)
    }
    const obj = { url: 'x' }
    expect(normalizeCoverUrl(obj)).toBe(obj)
    expect(cardCoverUrl(obj)).toBe(obj)
    expect(smallCoverUrl(obj)).toBe(obj)
  })

  it('heals every dead-host filename mapping, and host-only for unknown files', () => {
    const dead = 'https://jswxpxowdylsdxhixnfp.supabase.co/storage/v1/object/public/covers'
    const live = 'https://qldhyzgpxuzpsymongvf.supabase.co/storage/v1/object/public/covers'
    expect(normalizeCoverUrl(`${dead}/malaiyoram-veesiya-kaatre-800.jpg`))
      .toBe(`${live}/malaiyoram-veesiya-kaatre-cover-800.jpg`)
    expect(normalizeCoverUrl(`${dead}/vaazhvinil-800.jpg`))
      .toBe(`${live}/covers/vaazhvinil-orumurayenum-1795860725160.webp`)
    expect(normalizeCoverUrl(`${dead}/unknown-800.jpg`)).toBe(`${live}/unknown-800.jpg`)
    // Dead host healed even through smallCoverUrl variant mapping.
    expect(smallCoverUrl(`${dead}/marakka-mudiyuma-800.jpg`))
      .toBe('/assets/covers/marakka-mudiyuma-cover-400.webp')
  })

  it('cardCoverUrl extension and prefix boundaries are exact', () => {
    expect(cardCoverUrl('/assets/x.JPG')).toBe('/assets/x-800.webp')
    expect(cardCoverUrl('/assets/x.jpeg')).toBe('/assets/x-800.webp')
    expect(cardCoverUrl('/assets/x.JPEG')).toBe('/assets/x-800.webp')
    expect(cardCoverUrl('/assets/x.png')).toBe('/assets/x-800.webp')
    expect(cardCoverUrl('/assets/x.PNG')).toBe('/assets/x-800.webp')
    expect(cardCoverUrl('/assets/x.webp.jpg')).toBe('/assets/x.webp-800.webp')
    expect(cardCoverUrl('/assets/x.WEBP')).toBe('/assets/x.WEBP')
    expect(cardCoverUrl('/assets/x.gif')).toBe('/assets/x.gif')
    expect(cardCoverUrl('/assets/x.jpg?v=2')).toBe('/assets/x.jpg?v=2')
    expect(cardCoverUrl('/assets2/x.jpg')).toBe('/assets2/x.jpg')
    expect(cardCoverUrl('assets/x.jpg')).toBe('assets/x.jpg')
    expect(cardCoverUrl('/assets/noext')).toBe('/assets/noext')
  })

  it('smallCoverUrl -v2 suffix boundaries are exact', () => {
    expect(smallCoverUrl('https://x.co/c/song-V2.WEBP')).toBe('https://x.co/c/song-v2-400.webp')
    expect(smallCoverUrl('https://x.co/c/song-v2.webp?v=2')).toBe('https://x.co/c/song-v2.webp?v=2')
    expect(smallCoverUrl('https://x.co/c/songv2.webp')).toBe('https://x.co/c/songv2.webp')
    expect(smallCoverUrl('https://x.co/c/song-v2.jpg')).toBe('https://x.co/c/song-v2.jpg')
    expect(smallCoverUrl('https://x.co/c/song-v2-400.webp')).toBe('https://x.co/c/song-v2-400.webp')
    expect(smallCoverUrl('')).toBeNull()
  })
})

describe('coverUrl regex anchors (Stryker full-list, 22 Dec 2026)', () => {
  it('extension must be at end: .jpg.bak / -v2.webp.bak pass through', () => {
    expect(cardCoverUrl('/assets/x.jpg.bak')).toBe('/assets/x.jpg.bak')
    expect(cardCoverUrl('/assets/x.png.bak')).toBe('/assets/x.png.bak')
    expect(cardCoverUrl('/assets/x.jpeg.bak')).toBe('/assets/x.jpeg.bak')
    expect(smallCoverUrl('https://x.co/c/song-v2.webp.bak')).toBe('https://x.co/c/song-v2.webp.bak')
    expect(smallCoverUrl('https://x.co/c/song-v2.WEBP')).toBe('https://x.co/c/song-v2-400.webp')
  })
})

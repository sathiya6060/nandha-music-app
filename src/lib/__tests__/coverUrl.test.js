// M1 — cover variants: cards/player get the 800px WebP, OG keeps the original.
import { describe, it, expect } from 'vitest'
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
    expect(smallCoverUrl('/assets/vaazhvinil-cover-800.webp')).toBe('/assets/vaazhvinil-cover-800.webp')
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

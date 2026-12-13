// SEO regression (13 Dec 2026): album/artist pages declared a uuid
// canonical while the sitemap lists slug URLs, and their titles repeated
// the brand ("X | Nandha Music | Nandha Music").
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { clipDescription } from '../pageMeta.js'

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')

describe('clipDescription', () => {
  it('collapses whitespace and leaves short text alone', () => {
    expect(clipDescription('  a   b \n c ')).toBe('a b c')
  })
  it('cuts long text to 155 chars with an ellipsis', () => {
    const out = clipDescription('word '.repeat(80))
    expect(out.length).toBeLessThanOrEqual(155)
    expect(out.endsWith('…')).toBe(true)
  })
  it('handles empty input', () => {
    expect(clipDescription(undefined)).toBe('')
  })
})

describe('album/artist canonical + titles', () => {
  it('Album canonical is the slug URL the sitemap lists, not the uuid', () => {
    const src = read('pages/Album.jsx')
    expect(src).toContain("url: slug ? `/album/${slug}` : `/album/${album.id}`")
    expect(src).not.toContain('url: `/album/${album.id}`')
  })
  it('Artist canonical is the slug URL the sitemap lists, not the uuid', () => {
    const src = read('pages/Artist.jsx')
    expect(src).toContain("url: slug ? `/artist/${slug}` : `/artist/${artist.id}`")
    expect(src).not.toContain('url: `/artist/${artist.id}`')
  })
  it('titles/descriptions no longer repeat the brand (setPageMeta appends it once)', () => {
    expect(read('pages/Album.jsx')).not.toMatch(/title: `\$\{name\} — /)
    expect(read('pages/Artist.jsx')).not.toMatch(/description: `[^`]*\| Nandha Music`/)
    expect(read('pages/Album.jsx')).not.toMatch(/description: `[^`]*\| Nandha Music`/)
  })
})

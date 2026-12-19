import { describe, it, expect } from 'vitest'
import { parseAssetUrls, versionMatches } from './previewAssets.mjs'
describe('preview asset propagation gate', () => {
  it('parses hashed js/css assets from index html', () => {
    const html = '<script src="/assets/index-abc.js"></script><link href="/assets/index-def.css">'
    expect(parseAssetUrls(html, 'https://x.nandhamusic.pages.dev/')).toEqual([
      'https://x.nandhamusic.pages.dev/assets/index-abc.js',
      'https://x.nandhamusic.pages.dev/assets/index-def.css',
    ])
  })
  it('stale version.json does not match the deploy sha', () => {
    expect(versionMatches({ version: '1.2.44', commitSha: 'aa4bacf' }, 'ff3732dd')).toBe(false)
    expect(versionMatches({ version: '1.2.56', commitSha: 'ff3732dd123' }, 'ff3732dd123')).toBe(true)
  })
})

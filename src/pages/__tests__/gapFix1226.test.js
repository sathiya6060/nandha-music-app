import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
describe('v1.2.26 gap fix regression', () => {
  it('library playlist header counts songs, not playlists', () => {
    const s = read('../Library.jsx')
    expect(s).not.toContain("tp('playlists.tracks', userPlaylists.length)")
    expect(s).toContain('userPlaylists.reduce')
  })
  it('empty playlist says no songs, not no playlists', () => {
    expect(read('../PlaylistDetail.jsx')).toContain("t('playlists.noSongs')")
    for (const l of ['en', 'ta', 'hi']) expect(read(`../../locales/${l}.js`)).toContain('playlists.noSongs')
  })
  it('env gate wired into pre-deploy permanently', () => {
    expect(read('../../../scripts/pre-deploy-check.sh')).toContain('check-build-env.mjs')
    expect(read('../../../scripts/deploy-pages.sh')).toContain('pages deploy dist')
  })
})

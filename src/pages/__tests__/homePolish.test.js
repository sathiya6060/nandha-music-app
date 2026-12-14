import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const home = readFileSync(new URL('../Home.jsx', import.meta.url), 'utf8')
const discover = readFileSync(new URL('../Discover.jsx', import.meta.url), 'utf8')

describe('home polish regressions', () => {
  it('never renders a trailing separator for missing metadata', () => {
    expect(home).not.toContain("· {album.releaseDate || ''}")
    expect(home).not.toContain("{song.titleEn || ''} ·")
    expect(discover).not.toContain("· {track.album || ''}")
  })
  it('hides empty mixes instead of a disabled play button', () => {
    expect(home).toContain('visibleMixes')
    expect(home).toContain('mix.tracks.length > 0')
  })
})

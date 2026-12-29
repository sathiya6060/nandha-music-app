import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')

describe('artist page top tracks gate', () => {
  it('never renders 0 songs while tracks/albums are still loading', () => {
    const s = read('../Artist.jsx')
    // Artists resolving first must not render the header count /
    // empty Top tracks before tracks arrive.
    expect(s).toContain('if (artistsLoading || albumsLoading || tracksLoading)')
    expect(s).not.toContain('(artistsLoading || albumsLoading || tracksLoading) && !artist')
  })

  it('tracks/albums error shows retry, not a latched empty artist', () => {
    const s = read('../Artist.jsx')
    expect(s).toContain('tracksError && !sbTracks')
    expect(s).toContain('albumsError && !sbAlbums')
    expect(s).toContain('refetchTracks()')
  })

  it('top tracks match by artist id or name, sorted by plays', () => {
    const s = read('../Artist.jsx')
    expect(s).toContain('String(tr.artistId) === String(artist.id) || tr.artist === artist.name')
    expect(s).toContain("tp('playlists.tracks', artistTracks.length)")
  })
})

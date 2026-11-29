// Admin redesign — shell: nav groups + breadcrumb mapping.
// Pure-function tests — no DOM, no router needed.
import { describe, it, expect } from 'vitest'
import { NAV_GROUPS, NEW_MENU_ITEMS, getBreadcrumb } from '../../admin/lib/adminNav.js'

describe('NAV_GROUPS', () => {
  it('puts Dashboard ungrouped at the top, then Content / People / Insights / System', () => {
    expect(NAV_GROUPS.map((g) => g.groupKey)).toEqual([
      null,
      'admin.navContent',
      'admin.navPeople',
      'admin.navInsights',
      'admin.navSystem',
    ])
    expect(NAV_GROUPS[0].items).toEqual([{ to: '/admin', key: 'admin.dashboard', end: true }])
  })

  it('groups Tracks, Review queue, Albums, Artists, Lyrics, Playlists under Content', () => {
    expect(NAV_GROUPS[1].items.map((i) => i.to)).toEqual([
      '/admin/tracks',
      '/admin/review',
      '/admin/albums',
      '/admin/artists',
      '/admin/lyrics',
      '/admin/playlists',
    ])
  })

  it('groups Users under People, Analytics + Royalties under Insights, Settings + Audit Log under System', () => {
    expect(NAV_GROUPS[2].items).toEqual([{ to: '/admin/users', key: 'admin.users' }])
    expect(NAV_GROUPS[3].items).toEqual([
      { to: '/admin/analytics', key: 'admin.analytics' },
      { to: '/admin/royalties', key: 'admin.royalties' },
    ])
    expect(NAV_GROUPS[4].items).toEqual([
      { to: '/admin/settings', key: 'admin.siteSettings' },
      { to: '/admin/audit-log', key: 'admin.auditLog' },
    ])
  })
})

describe('NEW_MENU_ITEMS', () => {
  it('links Track to its editor route and the rest to their list pages (inline editors)', () => {
    expect(NEW_MENU_ITEMS).toEqual([
      { to: '/admin/tracks/new', key: 'admin.newTrack' },
      { to: '/admin/albums', key: 'admin.newAlbum' },
      { to: '/admin/artists', key: 'admin.newArtist' },
      { to: '/admin/playlists', key: 'admin.newPlaylist' },
    ])
  })
})

describe('getBreadcrumb', () => {
  it('returns just Dashboard (current) for /admin', () => {
    expect(getBreadcrumb('/admin')).toEqual([{ labelKey: 'admin.dashboard', to: null }])
  })

  it('returns Dashboard + the section for list pages', () => {
    // Table-driven (item 17 Sonar dedup): one expect shape, one row
    // per section — the same assertions, without eight copies of the
    // breadcrumb array.
    const cases = [
      ['/admin/tracks', 'admin.tracks'],
      ['/admin/review', 'admin.reviewQueue'],
      ['/admin/albums', 'admin.albums'],
      ['/admin/users', 'admin.users'],
      ['/admin/analytics', 'admin.analytics'],
      ['/admin/royalties', 'admin.royalties'],
      ['/admin/settings', 'admin.siteSettings'],
      ['/admin/audit-log', 'admin.auditLog'],
      ['/admin/artists', 'admin.artists'],
      ['/admin/lyrics', 'admin.lyrics'],
      ['/admin/playlists', 'admin.playlists'],
    ]
    for (const [path, labelKey] of cases) {
      expect(getBreadcrumb(path)).toEqual([
        { labelKey: 'admin.dashboard', to: '/admin' },
        { labelKey, to: null },
      ])
    }
  })

  it('returns Dashboard + Tracks + New track for /admin/tracks/new', () => {
    expect(getBreadcrumb('/admin/tracks/new')).toEqual([
      { labelKey: 'admin.dashboard', to: '/admin' },
      { labelKey: 'admin.tracks', to: '/admin/tracks' },
      { labelKey: 'admin.crumbNewTrack', to: null },
    ])
  })

  it('returns Dashboard + Tracks + Edit track for /admin/tracks/:id/edit', () => {
    for (const id of ['vaazhvinil-orumurayenum', '33333333-4444-5555-6666-777777777777']) {
      expect(getBreadcrumb(`/admin/tracks/${id}/edit`)).toEqual([
        { labelKey: 'admin.dashboard', to: '/admin' },
        { labelKey: 'admin.tracks', to: '/admin/tracks' },
        { labelKey: 'admin.crumbEditTrack', to: null },
      ])
    }
  })

  it('tolerates a trailing slash', () => {
    expect(getBreadcrumb('/admin/tracks/')).toEqual([
      { labelKey: 'admin.dashboard', to: '/admin' },
      { labelKey: 'admin.tracks', to: null },
    ])
  })

  it('falls back to just Dashboard for unknown paths', () => {
    expect(getBreadcrumb('/admin/nope')).toEqual([{ labelKey: 'admin.dashboard', to: null }])
    expect(getBreadcrumb('')).toEqual([{ labelKey: 'admin.dashboard', to: null }])
  })
})

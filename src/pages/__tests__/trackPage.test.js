// Track page resolution (28 Nov 2026).
//
// After a track is deleted from the DB, its public page still
// rendered the full song from the static fallback catalog — the
// page used the fallback whenever the DB did not resolve the
// track, conflating "deleted" with "DB unreachable". The fix:
// the fallback applies ONLY when a DB fetch actually failed; a
// DB-reached absence shows Not Found. PR #18 (28 Nov 2026):
// the static fallback is gone entirely — while the DB answers,
// the page shows a loading state; when the DB fetch fails, an
// error state; a DB-reached absence shows Not Found. These tests
// render the REAL Track page in jsdom with mocked data hooks and
// fail on the old fallback behaviour.
import { describe, it, expect, vi } from 'vitest'
import {
  installDom,
  mockVaazhvinil,
  mockMalaiyoram,
  mockMarakka,
} from '../../lib/__tests__/testHelpers.js'

// Review #8: TrackRow records which tracks the album list rendered.
const trackRowIds = vi.hoisted(() => [])

const mockPageState = vi.hoisted(() => ({
  track: null,
  trackLoading: false,
  trackError: false,
  tracks: null,
  tracksLoading: false,
  tracksError: false,
}))

vi.mock('../../lib/supabaseCatalog.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    useTrack: () => ({
      data: mockPageState.track,
      isLoading: mockPageState.trackLoading,
      isError: mockPageState.trackError,
      refetch: vi.fn(),
    }),
    useTracks: () => ({
      data: mockPageState.tracks,
      isLoading: mockPageState.tracksLoading,
      isError: mockPageState.tracksError,
    }),
  }
})

vi.mock('../../lib/i18n.js', () => ({
  useI18n: () => ({ lang: 'en', setLang: () => {}, t: (k) => k, tp: (k) => k, locales: ['en'] }),
}))

vi.mock('../../player/usePlayer.js', () => ({
  usePlayer: () => ({ play: vi.fn(), openPlayer: vi.fn(), addToQueue: vi.fn(), setNotice: vi.fn() }),
}))

vi.mock('../../player/playerHelpers.js', () => ({
  formatTime: (s) => `${s}`,
}))

vi.mock('../../lib/shareCard.js', () => ({
  shareOrDownloadStoryCard: async () => 'shared',
}))

vi.mock('../../lib/pageMeta.js', () => ({
  setPageMeta: () => {},
  resetPageMeta: () => {},
  // P-M4 (batch 2): Track sets MusicRecording JSON-LD on mount.
  setJsonLd: () => {},
  // Pre-existing import (share feature) — unused by these tests,
  // but the mock must provide it or the module fails to load.
  absoluteUrl: (path) => `https://nandhamusic.pages.dev${path || ''}`,
}))

vi.mock('../../components/TrackRow.jsx', () => ({
  default: (props) => {
    trackRowIds.push(props.track?.id)
    return null
  },
}))
vi.mock('../../components/PinButton.jsx', () => ({ default: () => null }))
vi.mock('../../components/HideButton.jsx', () => ({ default: () => null }))

const vaazhvinil = mockVaazhvinil()
const malaiyoram = mockMalaiyoram()
const marakka = mockMarakka()

async function renderTrackPage(route) {
  installDom(`https://nandhamusic.pages.dev${route}`)
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter, Routes, Route } = await import('react-router-dom')
  const { default: Track } = await import('../Track.jsx')

  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(
      h(
        MemoryRouter,
        { initialEntries: [route] },
        h(Routes, null, h(Route, { path: '/track/:id', element: h(Track) })),
      ),
    )
  })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50))
  })
  return {
    container,
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    },
  }
}

function resetState() {
  trackRowIds.length = 0
  mockPageState.track = null
  mockPageState.trackLoading = false
  mockPageState.trackError = false
  mockPageState.tracks = null
  mockPageState.tracksLoading = false
  mockPageState.tracksError = false
}

describe('Track page', () => {
  it('shows Not Found when the DB was reached and the track is absent (deleted)', async () => {
    resetState()
    mockPageState.tracks = [malaiyoram, marakka]
    mockPageState.track = null
    const { container, cleanup } = await renderTrackPage('/track/vaazhvinil-orumurayenum')
    try {
      expect(container.innerHTML).toContain('track.notFound')
      expect(container.innerHTML).not.toContain('Vaazhvinil Orumurayenum')
      expect(container.innerHTML).not.toContain('வாழ்வினில் ஒருமுறையேனும்')
    } finally {
      await cleanup()
    }
  })

  it('shows a loading state while the queries are still loading — never the track', async () => {
    resetState()
    mockPageState.tracks = null
    mockPageState.tracksLoading = true
    mockPageState.track = null
    mockPageState.trackLoading = true
    const { container, cleanup } = await renderTrackPage('/track/vaazhvinil-orumurayenum')
    try {
      // PR #18: the static fallback is gone — no instant placeholder
      // while the DB is still answering; the page shows "Loading…"
      // and must not show the track title before the DB confirms it.
      expect(container.innerHTML).toContain('common.loading')
      expect(container.innerHTML).not.toContain('Vaazhvinil Orumurayenum')
      expect(container.innerHTML).not.toContain('வாழ்வினில் ஒருமுறையேனும்')
    } finally {
      await cleanup()
    }
  })

  it('shows an error state when the DB fetch actually failed — never a substitute track', async () => {
    resetState()
    mockPageState.tracks = undefined
    mockPageState.tracksError = true
    mockPageState.track = undefined
    mockPageState.trackError = true
    const { container, cleanup } = await renderTrackPage('/track/vaazhvinil-orumurayenum')
    try {
      expect(container.innerHTML).toContain('common.loadFailed')
      expect(container.innerHTML).not.toContain('Vaazhvinil Orumurayenum')
      expect(container.innerHTML).not.toContain('வாழ்வினில் ஒருமுறையேனும்')
    } finally {
      await cleanup()
    }
  })

  it('renders the DB track when it exists', async () => {
    resetState()
    mockPageState.tracks = [vaazhvinil, malaiyoram, marakka]
    mockPageState.track = vaazhvinil
    const { container, cleanup } = await renderTrackPage('/track/vaazhvinil-orumurayenum')
    try {
      expect(container.innerHTML).toContain('Vaazhvinil Orumurayenum')
      expect(container.innerHTML).toContain('Nandha Music')
    } finally {
      await cleanup()
    }
  })

  // Review #8 (10 Dec 2026): an album-less track must not list every
  // other album-less single as "more from this album".
  it('shows no album list for a track without an albumId', async () => {
    resetState()
    const single = mockVaazhvinil({ albumId: undefined, album: undefined })
    mockPageState.tracks = [
      single,
      mockMalaiyoram({ albumId: undefined, album: undefined }),
      mockMarakka({ albumId: null, album: undefined }),
    ]
    mockPageState.track = single
    const { container, cleanup } = await renderTrackPage('/track/vaazhvinil-orumurayenum')
    try {
      expect(container.innerHTML).toContain('Vaazhvinil Orumurayenum')
      expect(trackRowIds).toEqual([])
    } finally {
      await cleanup()
    }
  })

  it('still lists the other tracks of a real album', async () => {
    resetState()
    const sameAlbum = mockMalaiyoram({ albumId: vaazhvinil.albumId, album: vaazhvinil.album })
    const otherAlbum = mockMarakka({ albumId: 'some-other-album', album: 'Some Other Album' })
    mockPageState.tracks = [vaazhvinil, sameAlbum, otherAlbum]
    mockPageState.track = vaazhvinil
    const { cleanup } = await renderTrackPage('/track/vaazhvinil-orumurayenum')
    try {
      expect(trackRowIds).toContain(vaazhvinil.id)
      expect(trackRowIds).toContain(sameAlbum.id)
      expect(trackRowIds).not.toContain(otherAlbum.id)
    } finally {
      await cleanup()
    }
  })
})

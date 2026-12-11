// Liked page (review #9, 10 Dec 2026): opening /liked must never
// delete likes. The catalog it compares against is published-only and
// keyed by slug, so a renamed slug or a temporarily unpublished /
// scheduled track used to look "orphan" and its like was pruned from
// localStorage for good. Renders the REAL Liked page in jsdom with a
// mocked catalog hook.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  installDom,
  mockVaazhvinil,
  mockMalaiyoram,
} from '../../lib/__tests__/testHelpers.js'

vi.setConfig({ testTimeout: 20000 })

const rowIds = vi.hoisted(() => [])
const mockPageState = vi.hoisted(() => ({ tracks: [], isLoading: false, isError: false }))

vi.mock('../../lib/supabaseCatalog.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    useTracks: () => ({
      data: mockPageState.tracks,
      isLoading: mockPageState.isLoading,
      isError: mockPageState.isError,
      refetch: vi.fn(),
    }),
  }
})

vi.mock('../../lib/i18n.js', () => ({
  useI18n: () => ({ lang: 'en', setLang: () => {}, t: (k) => k, tp: (k) => k, locales: ['en'] }),
}))

vi.mock('../../player/usePlayer.js', () => ({
  usePlayer: () => ({ play: vi.fn() }),
}))

vi.mock('../../components/TrackRow.jsx', () => ({
  default: (props) => {
    rowIds.push(props.track?.id)
    return null
  },
}))

const vaazhvinil = mockVaazhvinil()
const malaiyoram = mockMalaiyoram()

async function renderLiked() {
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter } = await import('react-router-dom')
  const { default: Liked } = await import('../Liked.jsx')

  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(h(MemoryRouter, { initialEntries: ['/liked'] }, h(Liked)))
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

describe('Liked page (review #9)', () => {
  beforeEach(() => {
    installDom('https://nandhamusic.pages.dev/liked')
    localStorage.clear()
    rowIds.length = 0
    mockPageState.tracks = []
    mockPageState.isLoading = false
    mockPageState.isError = false
  })

  it('shows only catalog tracks but keeps likes the published catalog does not list', async () => {
    const liked = [
      vaazhvinil.id,
      // Temporarily unpublished / scheduled: not in the published list.
      malaiyoram.id,
      // An old slug (renamed track) — not a known-deleted id either.
      'vaazhvinil-old-slug',
    ]
    localStorage.setItem('nandha-liked', JSON.stringify(liked))
    mockPageState.tracks = [vaazhvinil]
    const { cleanup } = await renderLiked()
    try {
      expect(rowIds).toContain(vaazhvinil.id)
      expect(rowIds).not.toContain(malaiyoram.id)
      // Nothing was pruned from storage.
      expect(JSON.parse(localStorage.getItem('nandha-liked'))).toEqual(liked)
    } finally {
      await cleanup()
    }
  })

  it('an unpublished like comes back once the track is in the catalog again', async () => {
    localStorage.setItem('nandha-liked', JSON.stringify([malaiyoram.id]))
    mockPageState.tracks = [vaazhvinil]
    const first = await renderLiked()
    try {
      expect(first.container.innerHTML).toContain('liked.empty')
    } finally {
      await first.cleanup()
    }
    rowIds.length = 0
    mockPageState.tracks = [vaazhvinil, malaiyoram]
    const second = await renderLiked()
    try {
      expect(rowIds).toContain(malaiyoram.id)
      expect(JSON.parse(localStorage.getItem('nandha-liked'))).toEqual([malaiyoram.id])
    } finally {
      await second.cleanup()
    }
  })
})

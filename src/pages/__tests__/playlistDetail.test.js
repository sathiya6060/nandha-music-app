// PlaylistDetail user-playlist management (item #3, 29 Nov 2026).
// Renders the REAL PlaylistDetail in jsdom with mocked data hooks:
// rename (inline form), delete (real ConfirmDialog + navigation),
// remove track, reorder (move buttons), and move buttons disabled
// for curated playlists.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  installDom,
  mockVaazhvinil,
  mockMalaiyoram,
  mockMarakka,
} from '../../lib/__tests__/testHelpers.js'

// Same import-cost note as the picker tests: the first test pays
// the dynamic-import cost of React + the detail page's import tree,
// over 5s on this loaded VM.
vi.setConfig({ testTimeout: 20000 })

const toastCalls = vi.hoisted(() => [])
const mockPageState = vi.hoisted(() => ({
  curated: [],
  tracks: [],
  tracksLoading: false,
}))

vi.mock('../../lib/supabaseCatalog.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    usePlaylists: () => ({
      data: mockPageState.curated,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    }),
    useTracks: () => ({
      data: mockPageState.tracks,
      isLoading: mockPageState.tracksLoading,
      isError: false,
      refetch: vi.fn(),
    }),
  }
})

vi.mock('../../lib/i18n.js', () => ({
  useI18n: () => ({
    lang: 'en',
    setLang: () => {},
    t: (k, vars) => {
      let out = k
      if (vars) for (const [key, value] of Object.entries(vars)) out = out.replace(`{{${key}}}`, value)
      return out
    },
    tp: (k) => k,
    locales: ['en'],
  }),
  localizedTitle: (p) => p?.title || p?.titleEn || p?.titleTa || '',
  localizedDescription: (p) => p?.description || '',
}))

vi.mock('../../player/PlayerContext.jsx', () => ({
  usePlayer: () => ({ play: vi.fn() }),
}))

vi.mock('../../lib/toast.jsx', () => ({ useToast: () => (msg) => toastCalls.push(msg) }))
vi.mock('../../lib/pageMeta.js', () => ({
  setPageMeta: () => {},
  resetPageMeta: () => {},
}))
vi.mock('../../lib/userLibrary.js', () => ({ syncPlaylists: async () => ({ ok: true }) }))
vi.mock('../../components/TrackRow.jsx', () => ({ default: () => null }))

import { USER_PLAYLISTS_KEY } from '../../lib/userPlaylists.js'

const vaazhvinil = mockVaazhvinil()
const malaiyoram = mockMalaiyoram()
const marakka = mockMarakka()

function seedUserPlaylist() {
  localStorage.setItem(
    USER_PLAYLISTS_KEY,
    JSON.stringify([
      {
        id: 'user-1',
        title: 'Road Mix',
        description: '',
        cover: null,
        trackIds: ['vaazhvinil-orumurayenum', 'malaiyoram-veesiya-kaatre', 'marakka-mudiyuma'],
        isUser: true,
        createdAt: new Date().toISOString(),
      },
    ]),
  )
}

async function renderDetail(route) {
  installDom(`https://nandhamusic.pages.dev${route}`)
  seedUserPlaylist()
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter, Routes, Route } = await import('react-router-dom')
  const { default: PlaylistDetail } = await import('../PlaylistDetail.jsx')

  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(
      h(
        MemoryRouter,
        { initialEntries: [route] },
        h(
          Routes,
          null,
          h(Route, { path: '/playlist/:id', element: h(PlaylistDetail) }),
          h(Route, { path: '/playlists', element: h('div', null, 'PLAYLISTS-PAGE') }),
        ),
      ),
    )
  })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50))
  })
  return {
    container,
    act,
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    },
  }
}

function findButton(container, text) {
  return [...container.querySelectorAll('button')].find((b) => b.textContent.includes(text))
}

function storedPlaylist() {
  return JSON.parse(localStorage.getItem(USER_PLAYLISTS_KEY))[0]
}

async function setInputValue(container, act, selector, value) {
  const input = container.querySelector(selector)
  expect(input, `input ${selector}`).toBeTruthy()
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
  await act(async () => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise((r) => setTimeout(r, 50))
  })
}

describe('PlaylistDetail user-playlist management', () => {
  beforeEach(() => {
    toastCalls.length = 0
    mockPageState.curated = [
      {
        id: 'curated-1',
        title: 'Best of Nandha',
        titleEn: 'Best of Nandha',
        description: '',
        cover: null,
        trackIds: ['vaazhvinil-orumurayenum', 'malaiyoram-veesiya-kaatre'],
      },
    ]
    mockPageState.tracks = [vaazhvinil, malaiyoram, marakka]
    mockPageState.tracksLoading = false
  })

  it('renames a user playlist via the inline form and toasts', async () => {
    const { container, act, cleanup } = await renderDetail('/playlist/user-1')
    try {
      await act(async () => {
        findButton(container, 'playlists.rename').dispatchEvent(
          new MouseEvent('click', { bubbles: true }),
        )
        await new Promise((r) => setTimeout(r, 50))
      })
      await setInputValue(container, act, '#playlist-rename-name', 'Renamed Mix')
      await act(async () => {
        container
          .querySelector('#playlist-rename-name')
          .closest('form')
          .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(storedPlaylist().title).toBe('Renamed Mix')
      expect(toastCalls).toContain('toast.playlistRenamed')
      expect(container.innerHTML).toContain('Renamed Mix')
    } finally {
      await cleanup()
    }
  })

  it('rejects an empty rename and keeps the old title', async () => {
    const { container, act, cleanup } = await renderDetail('/playlist/user-1')
    try {
      await act(async () => {
        findButton(container, 'playlists.rename').dispatchEvent(
          new MouseEvent('click', { bubbles: true }),
        )
        await new Promise((r) => setTimeout(r, 50))
      })
      await setInputValue(container, act, '#playlist-rename-name', '   ')
      await act(async () => {
        container
          .querySelector('#playlist-rename-name')
          .closest('form')
          .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(storedPlaylist().title).toBe('Road Mix')
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        'playlists.nameRequired',
      )
    } finally {
      await cleanup()
    }
  })

  it('deletes a user playlist only after confirming, then navigates away', async () => {
    const { container, act, cleanup } = await renderDetail('/playlist/user-1')
    try {
      await act(async () => {
        findButton(container, 'playlists.deletePlaylist').dispatchEvent(
          new MouseEvent('click', { bubbles: true }),
        )
        await new Promise((r) => setTimeout(r, 50))
      })
      // The dialog is open but nothing is deleted yet.
      expect(container.querySelector('[role="alertdialog"]')).toBeTruthy()
      expect(JSON.parse(localStorage.getItem(USER_PLAYLISTS_KEY))).toHaveLength(1)
      // Cancel keeps the playlist; confirm deletes it.
      await act(async () => {
        findButton(container, 'common.cancel').dispatchEvent(
          new MouseEvent('click', { bubbles: true }),
        )
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(JSON.parse(localStorage.getItem(USER_PLAYLISTS_KEY))).toHaveLength(1)
      await act(async () => {
        findButton(container, 'playlists.deletePlaylist').dispatchEvent(
          new MouseEvent('click', { bubbles: true }),
        )
        await new Promise((r) => setTimeout(r, 50))
      })
      await act(async () => {
        findButton(container, 'common.delete').dispatchEvent(
          new MouseEvent('click', { bubbles: true }),
        )
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(JSON.parse(localStorage.getItem(USER_PLAYLISTS_KEY))).toEqual([])
      expect(toastCalls).toContain('toast.playlistDeleted')
      expect(container.innerHTML).toContain('PLAYLISTS-PAGE')
    } finally {
      await cleanup()
    }
  })

  it('removes one track and toasts, keeping the rest in order', async () => {
    const { container, act, cleanup } = await renderDetail('/playlist/user-1')
    try {
      const removeBtn = container.querySelector(
        'button[aria-label^="playlists.removeFromPlaylist"]',
      )
      expect(removeBtn).toBeTruthy()
      await act(async () => {
        removeBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(storedPlaylist().trackIds).toEqual([
        'malaiyoram-veesiya-kaatre',
        'marakka-mudiyuma',
      ])
      expect(toastCalls).toContain('toast.playlistTrackRemoved')
    } finally {
      await cleanup()
    }
  })

  it('reorders with the move buttons and toasts', async () => {
    const { container, act, cleanup } = await renderDetail('/playlist/user-1')
    try {
      const downBtn = container.querySelector('button[aria-label^="common.moveDown"]')
      expect(downBtn).toBeTruthy()
      expect(downBtn.disabled).toBe(false)
      await act(async () => {
        downBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(storedPlaylist().trackIds).toEqual([
        'malaiyoram-veesiya-kaatre',
        'vaazhvinil-orumurayenum',
        'marakka-mudiyuma',
      ])
      expect(toastCalls).toContain('toast.playlistReordered')
    } finally {
      await cleanup()
    }
  })

  it('shows no rename/delete/remove controls and disabled move buttons for curated lists', async () => {
    const { container, cleanup } = await renderDetail('/playlist/curated-1')
    try {
      expect(findButton(container, 'playlists.rename')).toBeUndefined()
      expect(findButton(container, 'playlists.deletePlaylist')).toBeUndefined()
      expect(
        container.querySelector('button[aria-label^="playlists.removeFromPlaylist"]'),
      ).toBeNull()
      const moveBtns = [...container.querySelectorAll('button[aria-label^="common.move"]')]
      expect(moveBtns.length).toBeGreaterThan(0)
      expect(moveBtns.every((b) => b.disabled)).toBe(true)
    } finally {
      await cleanup()
    }
  })
})

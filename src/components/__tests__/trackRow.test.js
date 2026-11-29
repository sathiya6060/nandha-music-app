// TrackRow liked-set helpers (pure localStorage logic, no DOM):
// toggleLiked round-trips.
//
// D3 (30 Nov 2026, mobile UI fix): the ⋯ menu carries Play / Like /
// Add to queue / Pin / Add to playlist, and the ≤639px CSS collapses
// the inline meta buttons so the title keeps ~226px at 390px instead
// of being crushed to ~16px.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { installDom, mockVaazhvinil } from '../../lib/__tests__/testHelpers.js'

// The first test pays the dynamic-import cost of React + the whole
// TrackRow import tree — over 5s on this loaded VM, so the default 5s
// timeout flakes. The tests themselves run in ~100ms once imported.
vi.setConfig({ testTimeout: 20000 })

const { playerState, toastCalls } = vi.hoisted(() => ({
  playerState: {
    track: null,
    isPlaying: false,
    isLoading: false,
    play: vi.fn(),
    playPause: vi.fn(),
    addToQueue: vi.fn(),
    setNotice: vi.fn(),
  },
  toastCalls: [],
}))

vi.mock('../../player/usePlayer.js', () => ({ usePlayer: () => playerState }))
vi.mock('../../lib/i18n.js', () => ({
  useI18n: () => ({
    lang: 'en',
    setLang: () => {},
    t: (k) => k,
    tp: (k) => k,
    locales: ['en'],
  }),
}))
vi.mock('../../lib/toast.jsx', () => ({ useToast: () => (msg) => toastCalls.push(msg) }))
vi.mock('../../lib/userLibrary.js', () => ({ syncLike: async () => ({ ok: false }) }))
vi.mock('../../lib/auth.jsx', () => ({
  useAuth: () => ({ user: null, isAdmin: false, loading: false }),
}))
vi.mock('../../lib/pwa.js', () => ({
  isTrackPinned: async () => false,
  cachePinnedTrack: async () => ({ ok: true }),
  unpinTrack: async () => true,
}))
vi.mock('../../lib/signedAudio.js', () => ({
  resolvePlayableUrl: async () => 'https://example.test/audio.mp3',
}))

import { getLikedIds, toggleLiked } from '../../lib/trackUtils.js'

function stubStorage() {
  const store = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  })
  vi.stubGlobal('window', { dispatchEvent: () => {} })
  return store
}

describe('liked ids', () => {
  beforeEach(() => {
    stubStorage()
  })

  it('toggleLiked adds then removes', () => {
    expect(toggleLiked('song-a')).toBe(true)
    expect(getLikedIds().has('song-a')).toBe(true)
    expect(toggleLiked('song-a')).toBe(false)
    expect(getLikedIds().has('song-a')).toBe(false)
  })
})

async function renderRow() {
  installDom('https://nandhamusic.pages.dev/')
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter } = await import('react-router-dom')
  const { default: TrackRow } = await import('../TrackRow.jsx')
  const track = mockVaazhvinil()
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(h(MemoryRouter, null, h(TrackRow, { track, queue: [track] })))
  })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50))
  })
  const click = async (el) => {
    await act(async () => {
      el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 50))
    })
  }
  return {
    track,
    container,
    act,
    click,
    menuButton: () =>
      [...container.querySelectorAll('button')].find((b) =>
        (b.getAttribute('aria-label') || '').startsWith('common.more'),
      ),
    menuItems: () => [...container.querySelectorAll('.atp-menu-item')],
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    },
  }
}

describe('TrackRow overflow menu (D3)', () => {
  beforeEach(() => {
    playerState.play.mockClear()
    playerState.playPause.mockClear()
    playerState.addToQueue.mockClear()
    playerState.setNotice.mockClear()
    toastCalls.length = 0
  })

  it('the ⋯ menu lists Play, Like, Add to queue, Pin and Add to playlist', async () => {
    const rendered = await renderRow()
    try {
      await rendered.click(rendered.menuButton())
      const labels = rendered.menuItems().map((b) => b.textContent)
      expect(labels).toContain('common.play')
      expect(labels).toContain('common.like')
      expect(labels).toContain('common.addToQueue')
      expect(labels).toContain('playlists.addToPlaylist')
      // Pin renders as a .sleep-option row (PinButton variant="row").
      expect(rendered.container.querySelector('.atp-menu .sleep-option')).not.toBeNull()
      // Add to playlist stays last.
      expect(labels[labels.length - 1]).toBe('playlists.addToPlaylist')
    } finally {
      await rendered.cleanup()
    }
  })

  it('Play in the menu plays the track and closes the menu', async () => {
    const rendered = await renderRow()
    try {
      await rendered.click(rendered.menuButton())
      const playItem = rendered.menuItems().find((b) => b.textContent === 'common.play')
      expect(playItem).toBeTruthy()
      await rendered.click(playItem)
      expect(playerState.play).toHaveBeenCalledWith(rendered.track, [rendered.track])
      expect(rendered.container.querySelector('.atp-menu')).toBeNull()
    } finally {
      await rendered.cleanup()
    }
  })

  // CSS guard (jsdom has no layout, so the 16px crush cannot be
  // measured here — guard the collapse rule itself): at ≤639px the
  // inline meta buttons hide and only the ⋯ trigger stays, so the
  // title column keeps its room.
  it('collapses the inline meta buttons at ≤639px so the title keeps room', () => {
    const cssPath = fileURLToPath(new URL('../../styles/theme.css', import.meta.url))
    const css = readFileSync(cssPath, 'utf8')
    const start = css.indexOf('@media (max-width: 639px)')
    expect(start).toBeGreaterThan(-1)
    const open = css.indexOf('{', start)
    let depth = 0
    let end = -1
    for (let i = open; i < css.length; i++) {
      if (css[i] === '{') depth++
      else if (css[i] === '}') {
        depth--
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    expect(end).toBeGreaterThan(open)
    const block = css.slice(open + 1, end)
    expect(block).toMatch(/\.track-row__meta\s*>\s*\.track-row__like/)
    expect(block).toMatch(/\.track-row__meta\s*>\s*\.track-row__queue/)
    expect(block).toMatch(/\.track-row__meta\s*>\s*\.player-icon-btn/)
    expect(block).toMatch(/\.track-row__meta\s*>\s*\.track-row__play/)
    expect(block).toMatch(/display:\s*none/)
  })
})

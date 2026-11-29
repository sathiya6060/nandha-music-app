// AddToPlaylistPicker render tests (item #3, 29 Nov 2026).
// Renders the REAL picker in jsdom with mocked i18n/toast and a
// stubbed localStorage — add to existing, create-new, already-added
// state, validation, and Esc-to-close.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { installDom } from '../../lib/__tests__/testHelpers.js'

// The first test pays the dynamic-import cost of React + the whole
// picker import tree (userLibrary → supabase → catalog) — over 5s
// on this loaded VM, so the default 5s timeout flakes. The tests
// themselves run in ~100ms once imported.
vi.setConfig({ testTimeout: 20000 })

const toastCalls = vi.hoisted(() => [])
const i18nMock = vi.hoisted(() => ({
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
}))

vi.mock('../../lib/i18n.js', () => i18nMock)
vi.mock('../../lib/toast.jsx', () => ({ useToast: () => (msg) => toastCalls.push(msg) }))
vi.mock('../../lib/userLibrary.js', () => ({ syncPlaylists: async () => ({ ok: true }) }))
vi.mock('../../player/PlayerContext.jsx', () => ({ usePlayer: () => null }))

import { USER_PLAYLISTS_KEY } from '../../lib/userPlaylists.js'

const track = {
  id: 'vaazhvinil-orumurayenum',
  titleTa: 'வாழ்வினில் ஒருமுறையேனும்',
  titleEn: 'Vaazhvinil Orumurayenum',
}

function seedPlaylists() {
  // installDom installs a FRESH jsdom window (and its localStorage)
  // per render, so seed here — after installDom, before render —
  // instead of stubbing storage in beforeEach.
  localStorage.setItem(
    USER_PLAYLISTS_KEY,
    JSON.stringify([
      { id: 'user-1', title: 'Road Mix', trackIds: [], isUser: true },
      { id: 'user-2', title: 'Devotional', trackIds: ['vaazhvinil-orumurayenum'], isUser: true },
    ]),
  )
}

async function renderPicker({ open = true, onClose = () => {}, seed = true } = {}) {
  installDom('https://nandhamusic.pages.dev/playlists')
  if (seed) seedPlaylists()
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { default: AddToPlaylistPicker } = await import('../AddToPlaylistPicker.jsx')
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(h(AddToPlaylistPicker, { track, open, onClose }))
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

function clickButton(container, act, label) {
  const button = [...document.querySelectorAll('button')].find((b) =>
    b.textContent.includes(label),
  )
  expect(button, `button "${label}"`).toBeTruthy()
  return act(async () => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise((r) => setTimeout(r, 50))
  })
}

describe('AddToPlaylistPicker', () => {
  beforeEach(() => {
    toastCalls.length = 0
  })

  it('lists existing playlists and adds the track on click, then closes', async () => {
    const onClose = vi.fn()
    const { container, act, cleanup } = await renderPicker({ onClose })
    try {
      expect(document.body.innerHTML).toContain('Road Mix')
      expect(document.body.innerHTML).toContain('Devotional')
      await clickButton(container, act, 'Road Mix')
      const stored = JSON.parse(localStorage.getItem(USER_PLAYLISTS_KEY))
      expect(stored.find((p) => p.id === 'user-1').trackIds).toEqual([
        'vaazhvinil-orumurayenum',
      ])
      expect(toastCalls).toContain('toast.playlistTrackAdded')
      expect(onClose).toHaveBeenCalled()
    } finally {
      await cleanup()
    }
  })

  it('disables a playlist that already has the track and labels it', async () => {
    const { cleanup } = await renderPicker()
    try {
      const button = [...document.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Devotional'),
      )
      expect(button).toBeTruthy()
      expect(button.disabled).toBe(true)
      expect(button.getAttribute('aria-label')).toContain('playlists.alreadyInPlaylist')
    } finally {
      await cleanup()
    }
  })

  it('creates a new playlist with the track and toasts', async () => {
    const onClose = vi.fn()
    const { container, act, cleanup } = await renderPicker({ onClose })
    try {
      await clickButton(container, act, 'playlists.newPlaylist')
      const input = document.querySelector('#atp-new-name')
      expect(input).toBeTruthy()
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      await act(async () => {
        setter.call(input, 'Fresh Mix')
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await new Promise((r) => setTimeout(r, 50))
      })
      await clickButton(container, act, 'playlists.createAndAdd')
      const stored = JSON.parse(localStorage.getItem(USER_PLAYLISTS_KEY))
      const fresh = stored.find((p) => p.title === 'Fresh Mix')
      expect(fresh).toBeTruthy()
      expect(fresh.trackIds).toEqual(['vaazhvinil-orumurayenum'])
      expect(toastCalls).toContain('toast.playlistTrackAdded')
      expect(onClose).toHaveBeenCalled()
    } finally {
      await cleanup()
    }
  })

  it('shows an inline error for an empty new-playlist name and creates nothing', async () => {
    const { container, act, cleanup } = await renderPicker()
    try {
      await clickButton(container, act, 'playlists.newPlaylist')
      await clickButton(container, act, 'playlists.createAndAdd')
      expect(document.querySelector('[role="alert"]')?.textContent).toContain(
        'playlists.nameRequired',
      )
      expect(JSON.parse(localStorage.getItem(USER_PLAYLISTS_KEY))).toHaveLength(2)
      expect(toastCalls).toEqual([])
    } finally {
      await cleanup()
    }
  })

  it('shows the create-first hint when there are no playlists yet', async () => {
    const { cleanup } = await renderPicker({ seed: false })
    try {
      expect(document.body.innerHTML).toContain('playlists.createFirst')
      expect(document.querySelectorAll('.atp-item')).toHaveLength(0)
    } finally {
      await cleanup()
    }
  })

  it('closes on Escape', async () => {
    const onClose = vi.fn()
    const { cleanup } = await renderPicker({ onClose })
    try {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await new Promise((r) => setTimeout(r, 50))
      expect(onClose).toHaveBeenCalled()
    } finally {
      await cleanup()
    }
  })

  it('closes when the backdrop is clicked but not when the panel is clicked', async () => {
    const onClose = vi.fn()
    const { act, cleanup } = await renderPicker({ onClose })
    try {
      // The backdrop is a real button (S6848 fix) behind the panel.
      const backdrop = document.querySelector('.atp-backdrop')
      expect(backdrop).toBeTruthy()
      await act(async () => {
        backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true }))
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(onClose).toHaveBeenCalledTimes(1)
    } finally {
      await cleanup()
    }
  })

  it('does not close when the panel itself is clicked', async () => {
    const onClose = vi.fn()
    const { act, cleanup } = await renderPicker({ onClose })
    try {
      await act(async () => {
        document
          .querySelector('.atp-panel')
          .dispatchEvent(new MouseEvent('click', { bubbles: true }))
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(onClose).not.toHaveBeenCalled()
    } finally {
      await cleanup()
    }
  })

  // Regression: live 29 Nov 2026 — the S6848 fix made the backdrop a real
  // <button> with position:absolute, which paints ABOVE the non-positioned
  // panel, so real clicks on the panel hit the backdrop and closed the
  // dialog. jsdom has no hit-testing, so the click tests above cannot catch
  // this — this test guards the stacking rule itself: the panel must be
  // positioned with a z-index above the backdrop (which has none).
  it('stacks the panel above the backdrop so panel clicks are not swallowed', () => {
    const cssPath = fileURLToPath(new URL('../add-to-playlist-picker.css', import.meta.url))
    const css = readFileSync(cssPath, 'utf8')
    const panelRule = css.match(/\.atp-panel\s*\{([^}]*)\}/)
    expect(panelRule).toBeTruthy()
    expect(panelRule[1]).toMatch(/position:\s*relative/)
    const zIndex = panelRule[1].match(/z-index:\s*(\d+)/)
    expect(zIndex).toBeTruthy()
    expect(Number(zIndex[1])).toBeGreaterThanOrEqual(1)
    const backdropRule = css.match(/\.atp-backdrop\s*\{([^}]*)\}/)
    expect(backdropRule).toBeTruthy()
    const backdropZ = backdropRule[1].match(/z-index:\s*(\d+)/)
    if (backdropZ) expect(Number(zIndex[1])).toBeGreaterThan(Number(backdropZ[1]))
  })

  it('renders nothing when closed', async () => {
    const { container, cleanup } = await renderPicker({ open: false })
    try {
      expect(container.innerHTML).toBe('')
      expect(document.querySelector('.atp-panel')).toBeNull()
    } finally {
      await cleanup()
    }
  })
})

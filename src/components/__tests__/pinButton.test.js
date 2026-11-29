// PinButton signed-in gate (item 19).
//
// Downloading a full song for offline must never bypass the guest
// gate: a guest tapping Pin gets a sign-in notice and NO download;
// a signed-in user pins normally. These tests render the REAL
// PinButton in jsdom with a controllable auth user.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { installDom, mockVaazhvinil } from '../../lib/__tests__/testHelpers.js'

const { authState, playerState, pinCalls } = vi.hoisted(() => ({
  authState: { user: null },
  playerState: { quality: '128', track: null, setNotice: vi.fn() },
  pinCalls: [],
}))

vi.mock('../../lib/auth.jsx', () => ({
  useAuth: () => ({ user: authState.user, isAdmin: false, loading: false }),
}))
vi.mock('../../player/PlayerContext.jsx', () => ({
  usePlayer: () => playerState,
}))
vi.mock('../../lib/pwa.js', () => ({
  isTrackPinned: async () => false,
  cachePinnedTrack: async (...args) => {
    pinCalls.push(args)
    return { ok: true }
  },
  unpinTrack: async () => true,
}))
vi.mock('../../lib/signedAudio.js', () => ({
  resolvePlayableUrl: async () => 'https://example.test/audio.mp3',
}))
vi.mock('../../lib/i18n.js', () => ({
  useI18n: () => ({ t: (k) => k, tp: (k) => k }),
}))

const track = mockVaazhvinil()

async function renderPinButton() {
  installDom('https://nandhamusic.pages.dev/')
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { default: PinButton } = await import('../../components/PinButton.jsx')

  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(h(PinButton, { track }))
  })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 10))
  })
  return {
    act,
    container,
    button: container.querySelector('button'),
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    },
  }
}

beforeEach(() => {
  authState.user = null
  playerState.setNotice.mockClear()
  pinCalls.length = 0
})

describe('PinButton signed-in gate (item 19)', () => {
  it('a guest tap shows a sign-in notice and downloads nothing', async () => {
    const rendered = await renderPinButton()
    try {
      expect(rendered.button.textContent).toContain('player.pin')
      await rendered.act(async () => {
        rendered.button.click()
        await new Promise((r) => setTimeout(r, 10))
      })
      expect(playerState.setNotice).toHaveBeenCalledWith('player.pinSignIn')
      expect(pinCalls).toHaveLength(0)
    } finally {
      await rendered.cleanup()
    }
  })

  it('a signed-in tap downloads the resolved playable URL', async () => {
    authState.user = { id: 'user-1', email: 'user@example.test' }
    const rendered = await renderPinButton()
    try {
      await rendered.act(async () => {
        rendered.button.click()
        await new Promise((r) => setTimeout(r, 10))
      })
      expect(pinCalls).toHaveLength(1)
      expect(pinCalls[0][0]).toBe(track)
      expect(pinCalls[0][1].playableUrl).toBe('https://example.test/audio.mp3')
      expect(playerState.setNotice).toHaveBeenCalledWith('player.pinSaved')
      expect(rendered.button.textContent).toContain('player.pinned')
    } finally {
      await rendered.cleanup()
    }
  })
})

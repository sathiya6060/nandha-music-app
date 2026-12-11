// Discover hook clip (review #7, 10 Dec 2026). The autoplay effect
// used to (a) seek to the hook after a fixed 400 ms — lost whenever
// minting the signed URL took longer — and (b) check the stop
// condition against the `player` captured at effect time, whose
// track / isPlaying were the PREVIOUS render's, so the hook never
// stopped. Now the seek waits for the player to report the hook's
// track loaded and playing, and the stop timer reads the live player
// through a ref. Renders the REAL DiscoverFeed with a player store
// the test drives render by render.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { installDom, mockVaazhvinil } from '../../lib/__tests__/testHelpers.js'

vi.setConfig({ testTimeout: 20000 })

const playerStore = vi.hoisted(() => {
  const store = {
    state: null,
    listeners: new Set(),
    set(patch) {
      store.state = { ...store.state, ...patch }
      store.listeners.forEach((l) => l())
    },
  }
  return store
})
const mockPageState = vi.hoisted(() => ({ tracks: [] }))

vi.mock('../../player/usePlayer.js', async () => {
  const { useSyncExternalStore } = await import('react')
  return {
    usePlayer: () =>
      useSyncExternalStore(
        (cb) => {
          playerStore.listeners.add(cb)
          return () => playerStore.listeners.delete(cb)
        },
        () => playerStore.state,
      ),
  }
})

vi.mock('../../lib/supabaseCatalog.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    useTracks: () => ({
      data: mockPageState.tracks,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    }),
  }
})

vi.mock('../../lib/i18n.js', () => ({
  useI18n: () => ({ lang: 'en', setLang: () => {}, t: (k) => k, tp: (k) => k, locales: ['en'] }),
}))

vi.mock('../../lib/pageMeta.js', () => ({
  setPageMeta: () => {},
  resetPageMeta: () => {},
}))

vi.mock('../../components/Spinner.jsx', () => ({ default: () => null }))

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function renderFeed() {
  installDom('https://nandhamusic.pages.dev/discover')
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { DiscoverFeed } = await import('../Discover.jsx')
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(h(DiscoverFeed))
  })
  await act(async () => {
    await wait(50)
  })
  return {
    act,
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    },
  }
}

describe('Discover hook clip (review #7)', () => {
  let play
  let seekTo
  let playPause

  beforeEach(() => {
    play = vi.fn()
    seekTo = vi.fn()
    playPause = vi.fn()
    playerStore.listeners.clear()
    playerStore.state = {
      track: null,
      isPlaying: false,
      isLoading: false,
      isGuest: false,
      play,
      seekTo,
      playPause,
    }
  })

  it('seeks only once the track has loaded, then stops after the hook duration', async () => {
    const hookTrack = mockVaazhvinil({ hookStartSec: 42, hookDurationSec: 0.3 })
    mockPageState.tracks = [hookTrack]
    const { act, cleanup } = await renderFeed()
    try {
      expect(play).toHaveBeenCalledTimes(1)
      expect(play.mock.calls[0][0].id).toBe(hookTrack.id)

      // loadTrackAt: track switches, load in flight (slow mint) —
      // well past the old fixed 400 ms, the seek must NOT have run.
      await act(async () => {
        playerStore.set({ track: hookTrack, isLoading: true, isPlaying: false })
        await wait(500)
      })
      expect(seekTo).not.toHaveBeenCalled()
      expect(playPause).not.toHaveBeenCalled()

      // Loaded + playing: seek to the hook now.
      await act(async () => {
        playerStore.set({ isLoading: false, isPlaying: true })
        await wait(50)
      })
      expect(seekTo).toHaveBeenCalledTimes(1)
      expect(seekTo).toHaveBeenCalledWith(42)
      expect(playPause).not.toHaveBeenCalled()

      // The stop timer reads the LIVE player (playing this track).
      await act(async () => {
        await wait(400)
      })
      expect(playPause).toHaveBeenCalledTimes(1)
    } finally {
      await cleanup()
    }
  })

  it('does not stop a different track the user switched to', async () => {
    const hookTrack = mockVaazhvinil({ hookStartSec: 10, hookDurationSec: 0.2 })
    mockPageState.tracks = [hookTrack]
    const { act, cleanup } = await renderFeed()
    try {
      await act(async () => {
        playerStore.set({ track: hookTrack, isLoading: false, isPlaying: true })
        await wait(50)
      })
      expect(seekTo).toHaveBeenCalledWith(10)
      await act(async () => {
        playerStore.set({ track: { id: 'some-other-track' }, isPlaying: true })
        await wait(350)
      })
      expect(playPause).not.toHaveBeenCalled()
    } finally {
      await cleanup()
    }
  })

  it('guests start at 0 (M4), still after the load', async () => {
    playerStore.state = { ...playerStore.state, isGuest: true }
    const hookTrack = mockVaazhvinil({ hookStartSec: 42, hookDurationSec: 30 })
    mockPageState.tracks = [hookTrack]
    const { act, cleanup } = await renderFeed()
    try {
      expect(seekTo).not.toHaveBeenCalled()
      await act(async () => {
        playerStore.set({ track: hookTrack, isLoading: false, isPlaying: true })
        await wait(50)
      })
      expect(seekTo).toHaveBeenCalledWith(0)
    } finally {
      await cleanup()
    }
  })
})

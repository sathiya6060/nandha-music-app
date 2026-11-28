// Player loading state (28 Nov 2026 live-verify).
//
// Pressing Play on Malaiyoram from Home left the seek at 0:00 for
// ~10 seconds with the button still showing Play — the signed audio
// URL is minted async (Edge Function) and nothing in the UI changed
// while the mint was in flight, so the tap looked ignored. Pressing
// Play again in the Now Playing bar then started playback — and the
// second tap re-minted, discarding the first mint. The fix: the
// player exposes `isLoading` while a track load is in flight, every
// Play surface shows a spinner + disables its button, and playPause
// is a no-op while loading (no double-mint). These tests render the
// REAL PlayerProvider + the REAL TrackCard / TrackRow / PlayerBar in
// jsdom with a deferred mint, and fail on the old code (no isLoading,
// no spinner, playPause re-mints).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  installDom,
  mockMalaiyoram,
} from '../../lib/__tests__/testHelpers.js'

vi.mock('../../lib/auth.jsx', () => ({
  useAuth: () => ({ user: null, isAdmin: false, loading: false }),
}))

vi.mock('../../lib/cache.js', () => ({
  recordPlay: () => {},
  flushPlays: async () => {},
}))

vi.mock('../../lib/supabaseCatalog.js', () => ({
  useTracks: () => ({ data: [], isLoading: false }),
}))

vi.mock('../../lib/mixes.js', () => ({
  getRadioCandidates: () => [],
}))

vi.mock('../../lib/pwa.js', () => ({
  getPinnedAudioBlobUrl: async () => null,
}))

vi.mock('../../lib/i18n.js', () => ({
  useI18n: () => ({ lang: 'en', setLang: () => {}, t: (k) => k, tp: (k) => k, locales: ['en'] }),
}))

vi.mock('../../lib/toast.jsx', () => ({
  useToast: () => null,
}))

vi.mock('../../lib/userLibrary.js', () => ({
  syncLike: async () => ({ ok: false }),
}))

// The signed-audio mock is mutable so each test controls the mint:
// a deferred promise (pending mint), a failure (null), or instant
// success. mintCalls counts mints — the playPause guard test asserts
// a second tap while loading does NOT mint again.
const mockSignedAudio = vi.hoisted(() => ({
  isSigned: false,
  mintCalls: 0,
  resolveImpl: async () => 'https://example.test/audio.mp3',
}))

vi.mock('../../lib/signedAudio.js', () => ({
  resolvePlayableUrl: (...args) => {
    mockSignedAudio.mintCalls += 1
    return mockSignedAudio.resolveImpl(...args)
  },
  isSignedTrack: () => mockSignedAudio.isSigned,
  dropSignedAudioUrl: () => {},
  dropAllSignedAudioUrls: () => {},
  fileNameOf: (t) => t?.id || '',
}))

const malaiyoram = mockMalaiyoram()

function deferredMint(url = 'https://example.test/audio.mp3') {
  let release
  const promise = new Promise((res) => {
    release = () => res(url)
  })
  return { promise, release }
}

async function renderHarness() {
  installDom('https://nandhamusic.pages.dev/', { media: true })
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter } = await import('react-router-dom')
  const { PlayerProvider, usePlayer } = await import('../PlayerContext.jsx')
  const { default: TrackCard } = await import('../../components/TrackCard.jsx')
  const { default: TrackRow } = await import('../../components/TrackRow.jsx')
  const { default: PlayerBar } = await import('../PlayerBar.jsx')

  let latestPlayer = null
  function Probe() {
    latestPlayer = usePlayer()
    return null
  }

  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(
      h(
        MemoryRouter,
        null,
        h(
          PlayerProvider,
          null,
          h(Probe),
          h(TrackCard, { track: malaiyoram }),
          h(TrackRow, { track: malaiyoram, index: 0, queue: [malaiyoram] }),
          h(PlayerBar),
        ),
      ),
    )
  })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50))
  })
  return {
    get player() {
      return latestPlayer
    },
    act,
    container,
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    },
  }
}

beforeEach(() => {
  mockSignedAudio.isSigned = false
  mockSignedAudio.mintCalls = 0
  mockSignedAudio.resolveImpl = async () => 'https://example.test/audio.mp3'
})

describe('PlayerProvider isLoading (first Play click)', () => {
  it('shows loading immediately while the signed URL is being minted', async () => {
    const mint = deferredMint()
    mockSignedAudio.resolveImpl = () => mint.promise
    const rendered = await renderHarness()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram])
      })
      // The tap registered at once: the provider is loading, and
      // every Play surface for this track shows a spinner + disables.
      expect(rendered.player.isLoading).toBe(true)
      expect(rendered.player.isPlaying).toBe(false)
      const cardBtn = rendered.container.querySelector('.track-card__play-btn')
      expect(cardBtn.disabled).toBe(true)
      expect(cardBtn.getAttribute('aria-label')).toBe('common.loading')
      expect(cardBtn.querySelector('.nm-spinner')).not.toBeNull()
      const rowBtn = rendered.container.querySelector('.track-row__cover-btn')
      expect(rowBtn.disabled).toBe(true)
      expect(rowBtn.querySelector('.nm-spinner')).not.toBeNull()
      const barBtn = rendered.container.querySelector('.player-play-btn')
      expect(barBtn).not.toBeNull()
      expect(barBtn.disabled).toBe(true)
      expect(barBtn.querySelector('.nm-spinner')).not.toBeNull()

      // The mint lands: playback starts and the loading state clears.
      await rendered.act(async () => {
        mint.release()
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.player.isLoading).toBe(false)
      expect(rendered.player.isPlaying).toBe(true)
      expect(rendered.container.querySelector('.track-card__play-btn').disabled).toBe(false)
      expect(rendered.container.querySelector('.player-play-btn').disabled).toBe(false)
      expect(rendered.container.querySelector('.nm-spinner')).toBeNull()
    } finally {
      await rendered.cleanup()
    }
  })

  it('a second Play tap while loading does NOT mint again', async () => {
    const mint = deferredMint()
    mockSignedAudio.resolveImpl = () => mint.promise
    const rendered = await renderHarness()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram])
      })
      expect(mockSignedAudio.mintCalls).toBe(1)
      await rendered.act(async () => {
        rendered.player.playPause()
        await new Promise((r) => setTimeout(r, 50))
      })
      // Still one mint, still loading — the tap was ignored instead
      // of discarding the in-flight mint and starting a second one.
      expect(mockSignedAudio.mintCalls).toBe(1)
      expect(rendered.player.isLoading).toBe(true)
      await rendered.act(async () => {
        mint.release()
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.player.isPlaying).toBe(true)
    } finally {
      await rendered.cleanup()
    }
  })

  it('a failed mint clears loading and shows the notice — never hangs on the spinner', async () => {
    mockSignedAudio.resolveImpl = async () => null
    const rendered = await renderHarness()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram])
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.player.isLoading).toBe(false)
      expect(rendered.player.isPlaying).toBe(false)
      expect(rendered.player.notice).toMatch(/Could not play/)
      expect(rendered.container.querySelector('.nm-spinner')).toBeNull()
    } finally {
      await rendered.cleanup()
    }
  })
})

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
  mockMalaiyoram,
  playerMockState,
  resetPlayerMockState,
  renderPlayerProvider,
} from '../../lib/__tests__/testHelpers.js'

// Shared PlayerProvider mocks (28 Nov 2026, PR #17) — the nine
// vi.mock blocks used to be copied into every player render test;
// they live in testHelpers.js now (see playerMockModules there).
// One-line async factories: mock factories are hoisted and cannot
// reference top-level imports, so the helper is imported inside
// each factory.
vi.mock('../../lib/auth.jsx', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.auth)
vi.mock('../../lib/cache.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.cache)
vi.mock('../../lib/supabaseCatalog.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.supabaseCatalog)
vi.mock('../../lib/mixes.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.mixes)
vi.mock('../../lib/pwa.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.pwa)
vi.mock('../../lib/i18n.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.i18n)
vi.mock('../../lib/toast.jsx', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.toast)
vi.mock('../../lib/userLibrary.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.userLibrary)
vi.mock('../../lib/signedAudio.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.signedAudio)

const malaiyoram = mockMalaiyoram()

function deferredMint(url = 'https://example.test/audio.mp3') {
  let release
  const promise = new Promise((res) => {
    release = () => res(url)
  })
  return { promise, release }
}

// The render harness lives in testHelpers.js (renderPlayerProvider)
// — this file used to carry its own copy; the `track` option renders
// the real TrackCard / TrackRow / PlayerBar inside a MemoryRouter.
async function renderHarness() {
  return renderPlayerProvider({ track: malaiyoram })
}

beforeEach(() => {
  resetPlayerMockState()
})

describe('PlayerProvider isLoading (first Play click)', () => {
  it('shows loading immediately while the signed URL is being minted', async () => {
    const mint = deferredMint()
    playerMockState.signedAudio.resolveImpl = () => mint.promise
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
    playerMockState.signedAudio.resolveImpl = () => mint.promise
    const rendered = await renderHarness()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram])
      })
      expect(playerMockState.signedAudio.mintCalls).toBe(1)
      await rendered.act(async () => {
        rendered.player.playPause()
        await new Promise((r) => setTimeout(r, 50))
      })
      // Still one mint, still loading — the tap was ignored instead
      // of discarding the in-flight mint and starting a second one.
      expect(playerMockState.signedAudio.mintCalls).toBe(1)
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
    playerMockState.signedAudio.resolveImpl = async () => null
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

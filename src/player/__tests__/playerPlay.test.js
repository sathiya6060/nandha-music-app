// Player play() regression test (28 Nov 2026).
//
// Pressing Play on a track that is NOT in the given queue used to
// play queue[0] instead: play() did `findIndex` (-1) and then
// `target = idx >= 0 ? idx : 0`, so Malaiyoram played Vaazhvinil
// and a draft's Play played Vaazhvinil too. The fix appends the
// requested track and plays the appended index. These tests render
// the REAL PlayerProvider in jsdom and call its real play() — a
// helper-only test would stay green if play() stopped calling the
// helper, so the provider is the guard. jsdom is a devDependency
// for these render tests; nothing about it ships to the browser.
import { describe, it, expect, vi } from 'vitest'
import {
  mockVaazhvinil,
  mockMalaiyoram,
  mockMarakka,
  playerMockState,
  resetPlayerMockState,
  renderPlayerProvider,
} from '../../lib/__tests__/testHelpers.js'

// Shared PlayerProvider mocks (28 Nov 2026, PR #17) — the vi.mock
// blocks used to be copied into every player render test; they live
// in testHelpers.js now (see playerMockModules there). One-line
// async factories: mock factories are hoisted and cannot reference
// top-level imports, so the helper is imported inside each factory.
// (This file used to mock only six modules — the real i18n / toast /
// userLibrary modules loaded fine — but the shared set mocks all
// nine, so every player render test drives the same modules.)
vi.mock('../../lib/auth.jsx', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.auth)
vi.mock('../../lib/cache.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.cache)
vi.mock('../../lib/supabaseCatalog.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.supabaseCatalog)
vi.mock('../../lib/mixes.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.mixes)
vi.mock('../../lib/pwa.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.pwa)
vi.mock('../../lib/i18n.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.i18n)
vi.mock('../../lib/toast.jsx', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.toast)
vi.mock('../../lib/userLibrary.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.userLibrary)
vi.mock('../../lib/signedAudio.js', async () => (await import('../../lib/__tests__/testHelpers.js')).playerMockModules.signedAudio)

const vaazhvinil = mockVaazhvinil()
const malaiyoram = mockMalaiyoram()
const marakka = mockMarakka()

// The render harness lives in testHelpers.js (renderPlayerProvider)
// — this file used to carry its own copy.
async function renderPlayer() {
  return renderPlayerProvider()
}

describe('PlayerProvider play()', () => {
  it('plays the requested track when it is NOT in the queue — never queue[0]', async () => {
    const rendered = await renderPlayer()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [vaazhvinil, marakka])
        await new Promise((r) => setTimeout(r, 50))
      })
      const current = rendered.player
      expect(current.queue.map((t) => t.id)).toEqual([
        'vaazhvinil-orumurayenum',
        'marakka-mudiyuma',
        'malaiyoram-veesiya-kaatre',
      ])
      expect(current.queueIndex).toBe(2)
      expect(current.track?.id).toBe('malaiyoram-veesiya-kaatre')
    } finally {
      await rendered.cleanup()
    }
  })

  it('plays the track at its own index when it IS in the queue', async () => {
    const rendered = await renderPlayer()
    try {
      await rendered.act(async () => {
        rendered.player.play(vaazhvinil, [vaazhvinil, marakka])
        await new Promise((r) => setTimeout(r, 50))
      })
      const current = rendered.player
      expect(current.queue).toHaveLength(2)
      expect(current.queueIndex).toBe(0)
      expect(current.track?.id).toBe('vaazhvinil-orumurayenum')
    } finally {
      await rendered.cleanup()
    }
  })
})

describe('PlayerProvider load error (28 Nov 2026 live-verify)', () => {
  // Live: pressing Play on Malaiyoram put it in the Now Playing bar at
  // 0:00 but it never started; ~18s later the bar switched to
  // Vaazhvinil. The queue[0] fallback was already fixed (above), but
  // onError still skipped to the next playable on a load failure. A
  // track that cannot start must show "Could not play this track" and
  // STOP — never silently play a different song. Natural end-advance
  // (onEnded → next) is untouched.
  const resetSignedMock = () => {
    resetPlayerMockState()
  }

  it('a failed signed retry stops with the notice — never plays the next track', async () => {
    playerMockState.signedAudio.isSigned = true
    let mintCalls = 0
    playerMockState.signedAudio.resolveImpl = async () => {
      mintCalls += 1
      // First mint (initial load) succeeds; the signed retry fails.
      return mintCalls === 1 ? 'https://example.test/malaiyoram.mp3' : null
    }
    const rendered = await renderPlayer()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram, vaazhvinil, marakka])
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.player.track?.id).toBe('malaiyoram-veesiya-kaatre')
      expect(rendered.player.isPlaying).toBe(true)
      // Simulate the audio element failing to load (slow/failed mint).
      const audioEl = rendered.container.querySelector('audio')
      await rendered.act(async () => {
        audioEl.dispatchEvent(new Event('error'))
        await new Promise((r) => setTimeout(r, 100))
      })
      const current = rendered.player
      expect(current.track?.id).toBe('malaiyoram-veesiya-kaatre')
      expect(current.isPlaying).toBe(false)
      expect(current.notice).toMatch(/Could not play/)
    } finally {
      resetSignedMock()
      await rendered.cleanup()
    }
  })

  it('a second load error (retry used up, no pinned copy) also stops — never skips', async () => {
    playerMockState.signedAudio.isSigned = true
    // Every mint succeeds, so the signed retry re-attaches — but the
    // element fails again, reaching the final fallback.
    playerMockState.signedAudio.resolveImpl = async () => 'https://example.test/audio.mp3'
    const rendered = await renderPlayer()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram, vaazhvinil, marakka])
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.player.track?.id).toBe('malaiyoram-veesiya-kaatre')
      const audioEl = rendered.container.querySelector('audio')
      await rendered.act(async () => {
        audioEl.dispatchEvent(new Event('error'))
        await new Promise((r) => setTimeout(r, 100))
      })
      // Retry re-attached the same track; it is still Malaiyoram.
      expect(rendered.player.track?.id).toBe('malaiyoram-veesiya-kaatre')
      await rendered.act(async () => {
        audioEl.dispatchEvent(new Event('error'))
        await new Promise((r) => setTimeout(r, 100))
      })
      const current = rendered.player
      expect(current.track?.id).toBe('malaiyoram-veesiya-kaatre')
      expect(current.isPlaying).toBe(false)
      expect(current.notice).toMatch(/Could not play/)
    } finally {
      resetSignedMock()
      await rendered.cleanup()
    }
  })
})

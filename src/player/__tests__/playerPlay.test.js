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
import { describe, it, expect } from 'vitest'
import './playerTestMocks.js'
// (This file used to mock only six modules — the real i18n / toast /
// userLibrary modules loaded fine — but the shared set mocks all
// nine, so every player render test drives the same modules.)
import {
  mockVaazhvinil,
  mockMalaiyoram,
  mockMarakka,
  playerMockState,
  resetPlayerMockState,
  renderPlayerProvider,
} from '../../lib/__tests__/testHelpers.js'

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

describe('PlayerProvider guest-to-listener playback upgrade', () => {
  it('replaces the active preview with the full track after sign-in and keeps playback position', async () => {
    playerMockState.signedAudio.isSigned = true
    let mintCalls = 0
    playerMockState.signedAudio.resolveImpl = async (requestedTrack) => {
      mintCalls += 1
      const path = mintCalls === 1 ? 'previews' : 'audio'
      return `https://example.test/${path}/${requestedTrack.id}.mp3`
    }
    const rendered = await renderPlayer()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram, vaazhvinil])
        await new Promise((r) => setTimeout(r, 50))
      })
      const audio = rendered.audioEl
      expect(audio.src).toContain('/previews/')

      // jsdom's media stub does not update `paused` when play() resolves;
      // make this element reflect an actively playing preview.
      Object.defineProperty(audio, 'paused', {
        configurable: true,
        get: () => false,
      })
      audio.currentTime = 3

      await rendered.act(async () => {
        playerMockState.auth.user = { id: 'listener-1' }
        rendered.player.setVolume(0.7)
        await new Promise((r) => setTimeout(r, 50))
      })

      expect(mintCalls).toBe(2)
      expect(audio.src).toContain('/audio/')
      expect(audio.src).not.toContain('/previews/')
      expect(rendered.player.currentTime).toBe(3)
      expect(rendered.player.isGuest).toBe(false)
      await rendered.act(async () => {
        audio.dispatchEvent(new Event('loadedmetadata'))
        await new Promise((r) => setTimeout(r, 20))
      })
      expect(rendered.player.isPlaying).toBe(true)
    } finally {
      resetPlayerMockState()
      await rendered.cleanup()
    }
  })

  it('discards a guest preview mint that completes after the listener signs in', async () => {
    playerMockState.signedAudio.isSigned = true
    let releasePreview
    let mintCalls = 0
    playerMockState.signedAudio.resolveImpl = async (requestedTrack) => {
      mintCalls += 1
      if (mintCalls === 1) {
        return new Promise((resolve) => {
          releasePreview = () =>
            resolve(`https://example.test/previews/${requestedTrack.id}.mp3`)
        })
      }
      return `https://example.test/audio/${requestedTrack.id}.mp3`
    }
    const rendered = await renderPlayer()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram, vaazhvinil])
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.player.isLoading).toBe(true)

      await rendered.act(async () => {
        playerMockState.auth.user = { id: 'listener-1' }
        rendered.player.setVolume(0.7)
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(mintCalls).toBe(2)
      expect(rendered.audioEl.src).toContain('/audio/')

      await rendered.act(async () => {
        releasePreview()
        await new Promise((r) => setTimeout(r, 20))
      })
      expect(rendered.audioEl.src).toContain('/audio/')
      expect(rendered.audioEl.src).not.toContain('/previews/')
    } finally {
      resetPlayerMockState()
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

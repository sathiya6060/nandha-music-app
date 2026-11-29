// Player next-track prefetch regression test (Task 3, 30 Nov 2026).
//
// Signed tracks used to be EXCLUDED from the ~80% prefetch: the old
// comment said minting early would "burn a short-lived URL". With the
// 90 s expiry the next track's URL is minted at ~80% and cached, so
// the attach at track end reuses it while still fresh. These tests
// render the REAL PlayerProvider in jsdom (signed-in) and dispatch a
// real 'timeupdate' on the audio element — a helper-only test would
// stay green if the provider stopped calling the mint, so the
// provider is the guard. On the old code this file's first test
// FAILS: the signed prefetch is skipped and the mint count stays 1.
import { describe, it, expect, beforeEach } from 'vitest'
import './playerTestMocks.js'
import {
  mockVaazhvinil,
  mockMalaiyoram,
  playerMockState,
  resetPlayerMockState,
  renderPlayerProvider,
} from '../../lib/__tests__/testHelpers.js'

const vaazhvinil = mockVaazhvinil()
const malaiyoram = mockMalaiyoram()

async function renderPlayer() {
  return renderPlayerProvider()
}

describe('PlayerProvider next-track prefetch (Task 3)', () => {
  beforeEach(() => {
    resetPlayerMockState()
    playerMockState.auth.user = { id: 'user-1', email: 'test@example.com' }
    playerMockState.signedAudio.isSigned = true
  })

  it('mints the next signed track at 80% — and only once per track', async () => {
    const mintedFor = []
    playerMockState.signedAudio.resolveImpl = async (track) => {
      mintedFor.push(track?.id)
      return `https://example.test/${track?.id}.mp3`
    }
    const rendered = await renderPlayer()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram, vaazhvinil])
        await new Promise((r) => setTimeout(r, 50))
      })
      // Mint #1: the current track itself.
      expect(playerMockState.signedAudio.mintCalls).toBe(1)
      expect(mintedFor).toEqual(['malaiyoram-veesiya-kaatre'])
      const audioEl = rendered.audioEl
      // 100s of 351s (~28%): too early — no prefetch yet.
      await rendered.act(async () => {
        audioEl.currentTime = 100
        audioEl.dispatchEvent(new Event('timeupdate'))
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(playerMockState.signedAudio.mintCalls).toBe(1)
      // 290s of 351s (~83%): past 80% — the next track is minted.
      await rendered.act(async () => {
        audioEl.currentTime = 290
        audioEl.dispatchEvent(new Event('timeupdate'))
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(playerMockState.signedAudio.mintCalls).toBe(2)
      expect(mintedFor[1]).toBe('vaazhvinil-orumurayenum')
      // Another timeupdate past 80% must NOT mint again.
      await rendered.act(async () => {
        audioEl.currentTime = 300
        audioEl.dispatchEvent(new Event('timeupdate'))
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(playerMockState.signedAudio.mintCalls).toBe(2)
    } finally {
      await rendered.cleanup()
    }
  })
})

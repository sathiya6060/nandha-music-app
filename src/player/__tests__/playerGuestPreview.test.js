// Player guest preview-end regression test (PR #20, 29 Nov 2026).
//
// Guests play a pre-cut 5 s preview clip, so the <audio> 'ended'
// event fires when the CLIP ends — the timeupdate gate may never
// have fired at exactly 5.0 s. 'ended' for a guest is therefore
// ALWAYS the preview ending: it must stop on the same track with
// the sign-in banner, never auto-advance (the old code only stopped
// when the gate had already fired, so a clip ending first advanced
// to the next track — the PR #17 auto-advance, back in a new form).
// The guest duration shown is the 5 s clip, not the full track.
//
// These tests render the REAL PlayerProvider in jsdom (guest: the
// shared auth mock has user null) and dispatch a real 'ended' event
// on the audio element — no timeupdate at 5 s is dispatched first.
import { describe, it, expect } from 'vitest'
import './playerTestMocks.js'
import {
  mockVaazhvinil,
  mockMalaiyoram,
  renderPlayerProvider,
} from '../../lib/__tests__/testHelpers.js'

const vaazhvinil = mockVaazhvinil()
const malaiyoram = mockMalaiyoram()

async function renderPlayer() {
  return renderPlayerProvider()
}

describe('PlayerProvider guest preview end (PR #20)', () => {
  it("a guest 'ended' with the gate never fired still stops on the same track — never advances", async () => {
    const rendered = await renderPlayer()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram, vaazhvinil])
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.player.track?.id).toBe('malaiyoram-veesiya-kaatre')
      expect(rendered.player.isPlaying).toBe(true)
      // The guest hears the 5 s clip: duration shown is 5, not 351.
      expect(rendered.player.duration).toBe(5)
      // The clip ends WITHOUT any timeupdate at 5 s (the gate never
      // fired, so previewEnded is still false at this point).
      expect(rendered.player.previewEnded).toBe(false)
      const audioEl = rendered.container.querySelector('audio')
      await rendered.act(async () => {
        audioEl.dispatchEvent(new Event('ended'))
        await new Promise((r) => setTimeout(r, 50))
      })
      const current = rendered.player
      expect(current.track?.id).toBe('malaiyoram-veesiya-kaatre')
      expect(current.queueIndex).toBe(0)
      expect(current.isPlaying).toBe(false)
      expect(current.previewEnded).toBe(true)
    } finally {
      await rendered.cleanup()
    }
  })
})

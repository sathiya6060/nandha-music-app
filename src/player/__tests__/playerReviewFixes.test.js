// Regression tests for the lib-slice review fixes (10 Dec 2026):
// #4  clearQueue / removing the last queue item cancels the in-flight
//     load (no invisible autoplay with an empty queue),
// #12 a play counts only after ~30 s of ACTUALLY listened time,
// #14 a stale offline load revokes its discarded pinned blob URL.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import './playerTestMocks.js'
import {
  mockMalaiyoram,
  playerMockState,
  resetPlayerMockState,
  renderPlayerProvider,
} from '../../lib/__tests__/testHelpers.js'
import {
  accumulateListened,
  hasListenedEnough,
  newListenState,
} from '../playerHelpers.js'

const malaiyoram = mockMalaiyoram()

function deferredMint(url = 'https://example.test/audio.mp3') {
  let release
  const promise = new Promise((res) => {
    release = () => res(url)
  })
  return { promise, release }
}

beforeEach(() => {
  resetPlayerMockState()
})

describe('review #4 — emptying the queue cancels the in-flight load', () => {
  it('clearQueue during a mint: the late URL is never attached', async () => {
    const mint = deferredMint()
    playerMockState.signedAudio.resolveImpl = () => mint.promise
    const rendered = await renderPlayerProvider()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram])
      })
      await rendered.act(async () => {
        rendered.player.clearQueue()
      })
      await rendered.act(async () => {
        mint.release()
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.audioEl.getAttribute('src')).toBeNull()
      expect(rendered.player.isPlaying).toBe(false)
      expect(rendered.player.isLoading).toBe(false)
    } finally {
      await rendered.cleanup()
    }
  })

  it('removing the only queued track during a mint: the late URL is never attached', async () => {
    const mint = deferredMint()
    playerMockState.signedAudio.resolveImpl = () => mint.promise
    const rendered = await renderPlayerProvider()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram])
      })
      await rendered.act(async () => {
        rendered.player.removeFromQueue(0)
      })
      await rendered.act(async () => {
        mint.release()
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.audioEl.getAttribute('src')).toBeNull()
      expect(rendered.player.isPlaying).toBe(false)
    } finally {
      await rendered.cleanup()
    }
  })
})

describe('review #14 — a stale offline load revokes its pinned blob', () => {
  it('revokes the discarded blob URL', async () => {
    playerMockState.auth.user = { id: 'user-1', email: 'user@example.test' }
    playerMockState.pwa.pinnedBlobUrl = 'blob:stale-pinned-audio'
    const revoke = vi.fn()
    const originalRevoke = URL.revokeObjectURL
    URL.revokeObjectURL = revoke
    const rendered = await renderPlayerProvider()
    try {
      Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true })
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram])
        // Stale before the async pinned read resolves.
        rendered.player.clearQueue()
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.audioEl.getAttribute('src')).toBeNull()
      expect(revoke).toHaveBeenCalledWith('blob:stale-pinned-audio')
    } finally {
      Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true })
      URL.revokeObjectURL = originalRevoke
      await rendered.cleanup()
    }
  })
})

describe('review #12 — listened time, not position', () => {
  it('a seek to 0:30 adds nothing', () => {
    const s = newListenState()
    accumulateListened(s, 'a', 0)
    accumulateListened(s, 'a', 0.25)
    accumulateListened(s, 'a', 30) // scrub
    accumulateListened(s, 'a', 30.25)
    expect(s.sec).toBeCloseTo(0.5)
    expect(hasListenedEnough(s.sec)).toBe(false)
  })

  it('30 s of real playback counts', () => {
    const s = newListenState()
    for (let t = 0; t <= 30.5; t += 0.25) accumulateListened(s, 'a', t)
    expect(hasListenedEnough(s.sec)).toBe(true)
  })

  it('backward seeks add nothing and a new track resets', () => {
    const s = newListenState()
    accumulateListened(s, 'a', 10)
    accumulateListened(s, 'a', 11)
    accumulateListened(s, 'a', 2) // seek back
    expect(s.sec).toBeCloseTo(1)
    accumulateListened(s, 'b', 5)
    expect(s.id).toBe('b')
    expect(s.sec).toBe(0)
  })

  it('a natural end counts half of a short track, never a seek-to-end', () => {
    expect(hasListenedEnough(12, 20, { ended: true })).toBe(true)
    expect(hasListenedEnough(1, 240, { ended: true })).toBe(false)
    expect(hasListenedEnough(12, 20)).toBe(false)
  })
})

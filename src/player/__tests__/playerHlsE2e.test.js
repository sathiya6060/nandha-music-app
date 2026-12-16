// v1.2.28 HLS e2e regressions: prev/next paused preserve, repeat-off
// no wrap, buffering 'waiting', and card toggle preserving the queue.
import './playerTestMocks.js'
import { readFileSync } from 'node:fs'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  mockVaazhvinil,
  mockMalaiyoram,
  mockMarakka,
  resetPlayerMockState,
  renderPlayerProvider,
} from '../../lib/__tests__/testHelpers.js'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const makeQueue = () => [mockVaazhvinil(), mockMalaiyoram(), mockMarakka()]

describe('player HLS e2e regressions (v1.2.28)', () => {
  beforeEach(() => {
    resetPlayerMockState()
  })

  async function startPaused(index = 0) {
    const queue = makeQueue()
    const rendered = await renderPlayerProvider()
    await rendered.act(async () => {
      rendered.player.play(queue[index], queue)
      await sleep(50)
    })
    expect(rendered.player.track.id).toBe(queue[index].id)
    await rendered.act(async () => {
      rendered.audioEl.dispatchEvent(new window.Event('pause'))
      await sleep(10)
    })
    expect(rendered.player.isPlaying).toBe(false)
    return { rendered, queue }
  }

  async function setRepeatOff(rendered) {
    for (let i = 0; i < 3 && rendered.player.repeat !== 'off'; i += 1) {
      await rendered.act(async () => {
        rendered.player.cycleRepeat()
        await sleep(10)
      })
    }
    expect(rendered.player.repeat).toBe('off')
  }

  it('next while paused loads the next track without playing it', async () => {
    const { rendered, queue } = await startPaused(0)
    try {
      const playSpy = vi.spyOn(rendered.audioEl, 'play')
      await rendered.act(async () => {
        rendered.player.next()
        await sleep(50)
      })
      expect(rendered.player.track.id).toBe(queue[1].id)
      expect(rendered.player.queue.map((t) => t.id)).toEqual(queue.map((t) => t.id))
      expect(playSpy).not.toHaveBeenCalled()
      expect(rendered.player.isPlaying).toBe(false)
      expect(rendered.player.isLoading).toBe(false)
    } finally {
      await rendered.cleanup()
    }
  })

  it('prev while paused loads the previous track without playing it', async () => {
    const { rendered, queue } = await startPaused(1)
    try {
      const playSpy = vi.spyOn(rendered.audioEl, 'play')
      await rendered.act(async () => {
        rendered.player.prev()
        await sleep(50)
      })
      expect(rendered.player.track.id).toBe(queue[0].id)
      expect(playSpy).not.toHaveBeenCalled()
      expect(rendered.player.isPlaying).toBe(false)
    } finally {
      await rendered.cleanup()
    }
  })

  it('prev after 3s restarts current track, prev under 3s goes previous', async () => {
    const { rendered, queue } = await startPaused(1)
    try {
      rendered.audioEl.currentTime = 15
      await rendered.act(async () => {
        rendered.player.prev()
        await sleep(20)
      })
      expect(rendered.player.track.id).toBe(queue[1].id)
      expect(rendered.audioEl.currentTime).toBe(0)
      rendered.audioEl.currentTime = 1
      await rendered.act(async () => {
        rendered.player.prev()
        await sleep(50)
      })
      expect(rendered.player.track.id).toBe(queue[0].id)
    } finally {
      await rendered.cleanup()
    }
  })

  it('next at the last track does not wrap when repeat is off', async () => {
    const { rendered, queue } = await startPaused(2)
    try {
      await setRepeatOff(rendered)
      await rendered.act(async () => {
        rendered.player.next()
        await sleep(50)
      })
      expect(rendered.player.track.id).toBe(queue[2].id)
    } finally {
      await rendered.cleanup()
    }
  })

  it('prev at the first track does not wrap when repeat is off', async () => {
    const { rendered, queue } = await startPaused(0)
    try {
      await setRepeatOff(rendered)
      await rendered.act(async () => {
        rendered.player.prev()
        await sleep(50)
      })
      expect(rendered.player.track.id).toBe(queue[0].id)
    } finally {
      await rendered.cleanup()
    }
  })

  it('waiting sets isBuffering without isLoading, playing clears it', async () => {
    const { rendered } = await startPaused(0)
    try {
      await rendered.act(async () => {
        rendered.audioEl.dispatchEvent(new window.Event('play'))
        await sleep(10)
      })
      expect(rendered.player.isPlaying).toBe(true)
      await rendered.act(async () => {
        rendered.audioEl.dispatchEvent(new window.Event('waiting'))
        await sleep(10)
      })
      expect(rendered.player.isBuffering).toBe(true)
      expect(rendered.player.isLoading).toBe(false)
      await rendered.act(async () => {
        rendered.audioEl.dispatchEvent(new window.Event('playing'))
        await sleep(10)
      })
      expect(rendered.player.isBuffering).toBe(false)
    } finally {
      await rendered.cleanup()
    }
  })

  it('card and row toggle the current track instead of restarting it', () => {
    const card = readFileSync('src/components/TrackCard.jsx', 'utf8')
    const row = readFileSync('src/components/TrackRow.jsx', 'utf8')
    expect(card).toContain('if (isCurrent) player?.playPause?.()')
    expect(row).toContain('if (isCurrent)')
    expect(row).not.toContain('isCurrent && !onPlay')
  })
})

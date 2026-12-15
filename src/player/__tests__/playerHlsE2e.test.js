// v1.2.28 HLS e2e regressions: prev/next paused preserve, repeat-off
// no wrap, buffering 'waiting', and card toggle preserving the queue.
import './playerTestMocks.js'
import { readFileSync } from 'node:fs'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act } from '@testing-library/react'
import {
  mockTracks,
  resetMockState,
  installDom,
  flushAsync,
  renderPlayerProvider,
} from '../../lib/__tests__/testHelpers.js'

describe('player HLS e2e regressions (v1.2.28)', () => {
  let now

  beforeEach(() => {
    resetMockState()
    installDom()
    now = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  async function startPausedQueue() {
    const { player, audio } = renderPlayerProvider()
    const queue = mockTracks.slice(0, 3)
    act(() => player().play(queue[0], queue))
    await flushAsync()
    expect(player().track.id).toBe(queue[0].id)
    expect(player().isPlaying).toBe(true)
    now += 10_000 // past the double-tap grace window
    act(() => player().playPause())
    await flushAsync()
    expect(player().isPlaying).toBe(false)
    return { player, audio, queue }
  }

  it('next while paused loads the next track without playing it', async () => {
    const { player, audio, queue } = await startPausedQueue()
    const playCalls = audio.play.mock.calls.length
    act(() => player().next())
    await flushAsync()
    expect(player().track.id).toBe(queue[1].id)
    expect(player().queue.map((t) => t.id)).toEqual(queue.map((t) => t.id))
    expect(audio.play.mock.calls.length).toBe(playCalls)
    expect(player().isPlaying).toBe(false)
    expect(player().isLoading).toBe(false)
  })

  it('prev while paused loads the previous track without playing it', async () => {
    const { player, audio, queue } = await startPausedQueue()
    act(() => player().next())
    await flushAsync()
    expect(player().track.id).toBe(queue[1].id)
    const playCalls = audio.play.mock.calls.length
    act(() => player().prev())
    await flushAsync()
    expect(player().track.id).toBe(queue[0].id)
    expect(audio.play.mock.calls.length).toBe(playCalls)
    expect(player().isPlaying).toBe(false)
    expect(player().isLoading).toBe(false)
  })

  it('next at the last track does not wrap when repeat is off', async () => {
    const { player, queue } = await startPausedQueue()
    for (let i = 0; i < 3 && player().repeat !== 'off'; i += 1) {
      act(() => player().cycleRepeat())
    }
    expect(player().repeat).toBe('off')
    act(() => player().next())
    await flushAsync()
    act(() => player().next())
    await flushAsync()
    expect(player().track.id).toBe(queue[2].id)
    act(() => player().next())
    await flushAsync()
    expect(player().track.id).toBe(queue[2].id)
  })

  it('prev at the first track does not wrap when repeat is off', async () => {
    const { player, queue } = await startPausedQueue()
    for (let i = 0; i < 3 && player().repeat !== 'off'; i += 1) {
      act(() => player().cycleRepeat())
    }
    expect(player().repeat).toBe('off')
    act(() => player().prev())
    await flushAsync()
    expect(player().track.id).toBe(queue[0].id)
  })

  it("surfaces buffering on 'waiting' and clears it on 'playing'", async () => {
    const { player, audio } = renderPlayerProvider()
    const queue = mockTracks.slice(0, 2)
    act(() => player().play(queue[0], queue))
    await flushAsync()
    expect(player().isPlaying).toBe(true)
    expect(player().isBuffering).toBe(false)
    act(() => audio.dispatchEvent(new Event('waiting')))
    expect(player().isBuffering).toBe(true)
    expect(player().isLoading).toBe(false)
    act(() => audio.dispatchEvent(new Event('playing')))
    expect(player().isBuffering).toBe(false)
  })

  it('card and row toggle the current track instead of replacing the queue', () => {
    const card = readFileSync('src/components/TrackCard.jsx', 'utf8')
    const row = readFileSync('src/components/TrackRow.jsx', 'utf8')
    expect(card).toContain('if (isCurrent) player?.playPause?.()')
    expect(row).toContain('if (isCurrent)')
    expect(row).not.toContain('isCurrent && !onPlay')
  })
})

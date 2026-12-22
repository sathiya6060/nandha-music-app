// Mutation boundary tests (Stryker full-list, 22 Dec 2026): player /
// queue / playlist logic added to weekly mutation scope. Exact
// boundaries so flipped conditions fail, not just happy paths.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { pickNextIndexFrom, pickRadioCandidateFrom } from '../queueUtils.js'
import {
  guestPreviewEnded, stoppedPlayerState, resolvePlayTarget,
  readVolume, readQueue, readUserQueue, readStoredFlag,
  resolveAudioUrl, isPlayable, hookStartFor, formatTime,
} from '../playerUtils.js'
import {
  guestPreviewEnded as helperGuestEnded, stoppedPlayerState as helperStopped,
  resolvePlayTarget as helperResolve, resolveAudioUrl as helperAudioUrl,
  isPlayable as helperPlayable, canPlayOfflinePinned,
  newListenState, accumulateListened, hasListenedEnough,
  formatTime as helperFormatTime, PREVIEW_SECONDS, DOUBLE_TAP_GRACE_MS,
  PLAY_COUNT_SECONDS, LISTEN_MAX_STEP_SEC,
} from '../playerHelpers.js'
import { moveItemInList, moveVisibleItem } from '../../lib/playlistOrder.js'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

function stubStorage(map = new Map()) {
  vi.stubGlobal('localStorage', {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  })
  return map
}

describe('queueUtils boundaries', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  it('next/wrap/repeat-off exact', () => {
    expect(pickNextIndexFrom(list, 0, false)).toBe(1)
    expect(pickNextIndexFrom(list, 2, false)).toBe(0)
    expect(pickNextIndexFrom(list, 2, false, 'off')).toBe(2)
    expect(pickNextIndexFrom(list, 1, false, 'off')).toBe(2)
    expect(pickNextIndexFrom(list, 2, false, 'one')).toBe(0)
    expect(pickNextIndexFrom([{ id: 'a' }], 0, false)).toBe(0)
    expect(pickNextIndexFrom([], 0, false)).toBe(0)
  })
  it('shuffle uses random*length, never current', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99)
    expect(pickNextIndexFrom(list, 0, true)).toBe(2)
    vi.spyOn(Math, 'random').mockReturnValue(0)
    expect(pickNextIndexFrom(list, 1, true)).toBe(0)
  })
  it('radio candidate null edges', () => {
    expect(pickRadioCandidateFrom(null, null, new Set(), [])).toBeNull()
    expect(pickRadioCandidateFrom('nope', null, new Set(), [])).toBeNull()
    expect(pickRadioCandidateFrom([], null, new Set(), [])).toBeNull()
    expect(pickRadioCandidateFrom([{ id: 'a' }], { id: 'a' }, new Set(), [])).toBeNull()
  })
})

describe('playerUtils boundaries', () => {
  it('guest preview exact 5s', () => {
    expect(guestPreviewEnded(4.999, true)).toBe(false)
    expect(guestPreviewEnded(5, true)).toBe(true)
    expect(guestPreviewEnded(5, false)).toBe(false)
    expect(guestPreviewEnded(100, null)).toBe(false)
  })
  it('stopped state exact', () => {
    expect(stoppedPlayerState()).toEqual({
      queue: [], queueIndex: 0, isPlaying: false, isLoading: false,
      currentTime: 0, duration: 0, isPlayerOpen: false, previewEnded: false,
    })
  })
  it('resolvePlayTarget index 0 and null entries', () => {
    const a = { id: 'a' }; const b = { id: 'b' }
    expect(resolvePlayTarget([a, b], a)).toEqual({ queue: [a, b], target: 0 })
    expect(resolvePlayTarget([null, b], b).target).toBe(1)
    expect(resolvePlayTarget([a], null)).toEqual({ queue: [a, null], target: 1 })
    expect(resolvePlayTarget(null, a)).toEqual({ queue: [a], target: 0 })
  })
  it('readVolume clamp/default exact', () => {
    const m = stubStorage()
    expect(readVolume()).toBe(0.8)
    m.set('nandha-player-volume', '0'); expect(readVolume()).toBe(0)
    m.set('nandha-player-volume', '1'); expect(readVolume()).toBe(1)
    m.set('nandha-player-volume', '2'); expect(readVolume()).toBe(1)
    m.set('nandha-player-volume', '-1'); expect(readVolume()).toBe(0)
    m.set('nandha-player-volume', 'abc'); expect(readVolume()).toBe(0.8)
    m.set('nandha-player-volume', '0.5'); expect(readVolume()).toBe(0.5)
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('x') } })
    expect(readVolume()).toBe(0.8)
  })
  it('readQueue index boundaries + corrupt', () => {
    const m = stubStorage()
    expect(readQueue()).toEqual({ queue: [], queueIndex: 0 })
    const q = [{ id: 'a' }, { id: 'b' }]
    for (const [idx, want] of [[0, 0], [1, 1], [2, 0], [-1, 0], [0.5, 0], ['1', 0]]) {
      m.set('nandha-player-queue', JSON.stringify({ queue: q, queueIndex: idx }))
      expect(readQueue().queueIndex).toBe(want)
    }
    m.set('nandha-player-queue', 'not-json{')
    expect(readQueue()).toEqual({ queue: [], queueIndex: 0 })
    m.set('nandha-player-queue', JSON.stringify({ queue: 'nope' }))
    expect(readQueue()).toEqual({ queue: [], queueIndex: 0 })
  })
  it('readUserQueue + readStoredFlag exact', () => {
    const m = stubStorage()
    expect(readUserQueue()).toEqual([])
    m.set('nandha-player-userqueue', JSON.stringify([{ id: 'a' }]))
    expect(readUserQueue()).toEqual([{ id: 'a' }])
    expect(readStoredFlag('k', true)).toBe(true)
    expect(readStoredFlag('k', false)).toBe(false)
    m.set('k', '1'); expect(readStoredFlag('k', false)).toBe(true)
    m.set('k', '0'); expect(readStoredFlag('k', true)).toBe(false)
    m.set('k', 'true'); expect(readStoredFlag('k', true)).toBe(false)
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('x') } })
    expect(readStoredFlag('k', true)).toBe(true)
  })
  it('resolveAudioUrl/isPlayable fallbacks', () => {
    expect(resolveAudioUrl(null)).toBeNull()
    expect(resolveAudioUrl({})).toBeNull()
    expect(resolveAudioUrl({ audio320: 'x320.mp3' })).toContain('x320.mp3')
    expect(isPlayable(null)).toBe(false)
    expect(isPlayable({})).toBe(false)
    expect(isPlayable({ audio128: 'a.mp3' })).toBe(true)
  })
  it('hookStartFor boundaries', () => {
    expect(hookStartFor({ hookStartSec: 10, durationSec: 100 }, { fromDiscover: true })).toBe(10)
    expect(hookStartFor({ hookStartSec: 10, durationSec: 100 })).toBe(0)
    expect(hookStartFor({ hookStartSec: 0, durationSec: 100 }, { fromDiscover: true })).toBe(0)
    expect(hookStartFor({ hookStartSec: -1, durationSec: 100 }, { fromDiscover: true })).toBe(0)
    expect(hookStartFor({ hookStartSec: 100, durationSec: 100 }, { fromDiscover: true })).toBe(0)
    expect(hookStartFor({ hookStartSec: 99, durationSec: 100 }, { fromDiscover: true })).toBe(99)
    expect(hookStartFor(null, { fromDiscover: true })).toBe(0)
    expect(hookStartFor({ hookStartSec: 'x' }, { fromDiscover: true })).toBe(0)
  })
  it('formatTime exact', () => {
    expect(formatTime(0)).toBe('0:00')
    expect(formatTime(59.9)).toBe('0:59')
    expect(formatTime(60)).toBe('1:00')
    expect(formatTime(605)).toBe('10:05')
    expect(formatTime(-1)).toBe('0:00')
    expect(formatTime(Number.NaN)).toBe('0:00')
    expect(formatTime(Number.POSITIVE_INFINITY)).toBe('0:00')
  })
})

describe('playerHelpers boundaries', () => {
  it('constants exact', () => {
    expect(PREVIEW_SECONDS).toBe(5)
    expect(DOUBLE_TAP_GRACE_MS).toBe(700)
    expect(PLAY_COUNT_SECONDS).toBe(30)
    expect(LISTEN_MAX_STEP_SEC).toBe(2)
  })
  it('guest/stopped/resolve/audio mirror exact', () => {
    expect(helperGuestEnded(5, true)).toBe(true)
    expect(helperGuestEnded(4.999, true)).toBe(false)
    expect(helperStopped().queue).toEqual([])
    expect(helperStopped().isPlaying).toBe(false)
    const a = { id: 'a' }
    expect(helperResolve([a], a).target).toBe(0)
    expect(helperResolve([null, a], a).target).toBe(1)
    expect(helperAudioUrl(null)).toBeNull()
    expect(helperAudioUrl({ audio320: 'y.mp3' })).toContain('y.mp3')
    expect(helperPlayable({})).toBe(false)
    expect(helperPlayable({ audio128: 'a.mp3' })).toBe(true)
  })
  it('canPlayOfflinePinned exact', () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    expect(canPlayOfflinePinned({ pinnedOffline: true })).toBe(true)
    expect(canPlayOfflinePinned({ pinnedOffline: false })).toBe(false)
    expect(canPlayOfflinePinned(null)).toBe(false)
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    expect(canPlayOfflinePinned({ pinnedOffline: true })).toBe(false)
  })
  it('accumulateListened step boundaries: 0 and 2 excluded, seek excluded', () => {
    const s = newListenState()
    expect(s).toEqual({ id: null, sec: 0, lastT: null })
    accumulateListened(s, 'a', 10); expect(s).toEqual({ id: 'a', sec: 0, lastT: 10 })
    accumulateListened(s, 'a', 10); expect(s.sec).toBe(0)
    accumulateListened(s, 'a', 11); expect(s.sec).toBe(1)
    accumulateListened(s, 'a', 13); expect(s.sec).toBe(1)
    accumulateListened(s, 'a', 14.5); expect(s.sec).toBe(2.5)
    accumulateListened(s, 'a', 5); expect(s.sec).toBe(2.5)
    accumulateListened(s, 'b', 0); expect(s).toEqual({ id: 'b', sec: 0, lastT: 0 })
    expect(accumulateListened(null, 'a', 1)).toBeNull()
    accumulateListened(s, null, 1); expect(s.id).toBe('b')
    accumulateListened(s, 'b', Number.NaN); expect(s.lastT).toBe(0)
  })
  it('hasListenedEnough exact 30 / half-duration', () => {
    expect(hasListenedEnough(30, 300)).toBe(true)
    expect(hasListenedEnough(29.999, 300)).toBe(false)
    expect(hasListenedEnough(15, 40, { ended: true })).toBe(false)
    expect(hasListenedEnough(20, 40, { ended: true })).toBe(true)
    expect(hasListenedEnough(20, 40)).toBe(false)
    expect(hasListenedEnough(10, 0, { ended: true })).toBe(false)
    expect(hasListenedEnough(10, -5, { ended: true })).toBe(false)
    expect(hasListenedEnough(Number.NaN, 40, { ended: true })).toBe(false)
    expect(hasListenedEnough(30, Number.NaN, { ended: true })).toBe(true)
  })
  it('helper formatTime exact', () => {
    expect(helperFormatTime(0)).toBe('0:00')
    expect(helperFormatTime(61)).toBe('1:01')
    expect(helperFormatTime(-0.1)).toBe('0:00')
    expect(helperFormatTime('x')).toBe('0:00')
  })
})

describe('playlistOrder boundaries', () => {
  it('moveItemInList index edges return same reference', () => {
    const list = ['a', 'b', 'c']
    expect(moveItemInList(list, 0, 2)).toEqual(['b', 'c', 'a'])
    expect(moveItemInList(list, 2, 0)).toEqual(['c', 'a', 'b'])
    for (const [f, t] of [[-1, 1], [3, 1], [0, -1], [0, 3], [null, 1], [0, undefined], [1, 1]]) {
      expect(moveItemInList(list, f, t)).toBe(list)
    }
    expect(moveItemInList(null, 0, 1)).toBeNull()
  })
  it('moveVisibleItem unmappable edges same reference', () => {
    const ids = ['a', 'hidden', 'b', 'c']
    const vis = ['a', 'b', 'c']
    expect(moveVisibleItem(ids, vis, 0, 2)).toEqual(['hidden', 'b', 'c', 'a'])
    for (const [f, t] of [[-1, 1], [3, 1], [0, -1], [0, 3], [0.5, 1], [0, 1.5], [1, 1]]) {
      expect(moveVisibleItem(ids, vis, f, t)).toBe(ids)
    }
    expect(moveVisibleItem(ids, ['a', 'ghost'], 0, 1)).toBe(ids)
    expect(moveVisibleItem(ids, ['ghost', 'a'], 0, 1)).toBe(ids)
    expect(moveVisibleItem(null, vis, 0, 1)).toBeNull()
    expect(moveVisibleItem(ids, null, 0, 1)).toBe(ids)
  })
})

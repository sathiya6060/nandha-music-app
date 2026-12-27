import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  b64ToBytes, withKeyUri, markNoHls, isKnownNoHls, resetHlsState, HLS_KEY_PLACEHOLDER, waitForFirstFragment,
  playlistDurationSec, isCompleteVodPlaylist,
} from '../hlsPlayback.js'

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')

describe('hlsPlayback helpers', () => {
  beforeEach(() => resetHlsState())
  it('decodes the base64 key to 16 bytes', () => {
    const b64 = Buffer.from('0123456789abcdef').toString('base64')
    expect(Array.from(b64ToBytes(b64))).toHaveLength(16)
    expect(String.fromCharCode(...b64ToBytes(b64))).toBe('0123456789abcdef')
  })
  it('swaps only the key placeholder', () => {
    const pl = `#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="${HLS_KEY_PLACEHOLDER}",IV=0x00\nhttps://x/seg-000.ts`
    const out = withKeyUri(pl, 'blob:abc')
    expect(out).toContain('URI="blob:abc"')
    expect(out).not.toContain('hls-key://')
    expect(out).toContain('https://x/seg-000.ts')
  })
  it('negative cache expires after 10 minutes', () => {
    markNoHls('a.mp3', 1000)
    expect(isKnownNoHls('a.mp3', 1000 + 599_000)).toBe(true)
    expect(isKnownNoHls('a.mp3', 1000 + 601_000)).toBe(false)
  })
})

describe('isCompleteVodPlaylist (synthetic #57 duration gate)', () => {
  const playlist = (segments, endlist = true) =>
    ['#EXTM3U', ...Array.from({ length: segments }, (_, i) => `#EXTINF:6.000,\nseg-${String(i).padStart(3, '0')}.ts`), ...(endlist ? ['#EXT-X-ENDLIST'] : [])].join('\n')
  it('sums EXTINF durations', () => {
    expect(playlistDurationSec(playlist(38))).toBe(228)
    expect(playlistDurationSec('#EXTM3U')).toBe(0)
  })
  it('accepts a complete VOD matching the catalog duration', () => {
    expect(isCompleteVodPlaylist(playlist(38), 224)).toBe(true)
  })
  it('rejects a truncated <=30s window for a full song (forced failure)', () => {
    expect(isCompleteVodPlaylist(playlist(5), 224)).toBe(false)
    expect(isCompleteVodPlaylist(playlist(20), 224)).toBe(false)
  })
  it('rejects a live/windowed playlist without ENDLIST', () => {
    expect(isCompleteVodPlaylist(playlist(38, false), 224)).toBe(false)
  })
  it('engine passes the catalog duration and spec distinguishes HLS vs MP3', () => {
    expect(read('../../player/useAudioEngine.js')).toContain('expectedDurationSec: trackToLoad.durationSec')
    const spec = read('../../../e2e/signed-playback.spec.js')
    expect(spec).toContain("? 'hls'")
    expect(spec).toContain('bufferedEnd')
    expect(spec).toContain('final-state=')
  })
})

describe('waitForFirstFragment (v1.2.28)', () => {
  const Events = { FRAG_BUFFERED: 'fragBuffered', ERROR: 'error' }
  function fakeHls() {
    const handlers = {}
    return {
      on: (ev, fn) => { handlers[ev] = fn },
      emit: (ev, data) => handlers[ev]?.(ev, data),
    }
  }

  it('resolves true only on the first buffered fragment', async () => {
    const hls = fakeHls()
    let settled = false
    const p = waitForFirstFragment(hls, Events, vi.fn()).then((v) => { settled = true; return v })
    await Promise.resolve()
    expect(settled).toBe(false)
    hls.emit(Events.FRAG_BUFFERED, {})
    await expect(p).resolves.toBe(true)
  })

  it('resolves false on a fatal error before the first fragment, without onFatal', async () => {
    const hls = fakeHls()
    const onFatal = vi.fn()
    const p = waitForFirstFragment(hls, Events, onFatal)
    hls.emit(Events.ERROR, { fatal: true, type: 'networkError' })
    await expect(p).resolves.toBe(false)
    expect(onFatal).not.toHaveBeenCalled()
  })

  it('reports a fatal error after the first fragment exactly once', async () => {
    const hls = fakeHls()
    const onFatal = vi.fn()
    const p = waitForFirstFragment(hls, Events, onFatal)
    hls.emit(Events.FRAG_BUFFERED, {})
    await expect(p).resolves.toBe(true)
    hls.emit(Events.ERROR, { fatal: false })
    hls.emit(Events.ERROR, { fatal: true, type: 'mediaError' })
    hls.emit(Events.ERROR, { fatal: true, type: 'mediaError' })
    expect(onFatal).toHaveBeenCalledTimes(1)
  })
})

describe('wiring contracts', () => {
  it('engine tries HLS only for signed-in signed tracks and falls back to MP3', () => {
    const s = read('../../player/useAudioEngine.js')
    expect(s).toContain("isSignedTrack(trackToLoad) && !guestRef.current")
    expect(s).toContain('const mp3UrlPromise = !url && isSignedTrack(trackToLoad)')
    expect(s).toContain('url = mp3UrlPromise !== null ? await mp3UrlPromise')
    expect(s.indexOf('mp3UrlPromise =')).toBeLessThan(s.indexOf('attachHls(audio'))
  })
  it('hls.js is lazy-loaded, never statically imported', () => {
    const s = read('../hlsPlayback.js')
    expect(s).toContain("await import('hls.js')")
    expect(s).not.toMatch(/^import .* from 'hls\.js'/m)
    expect(s).toContain('enableWorker: false')
  })
  it('CSP allows blob: for the playlist/key fetch and still no unsafe-eval', () => {
    const h = read('../../../public/_headers')
    expect(h).toMatch(/connect-src 'self' blob:/)
    expect(h).not.toContain('unsafe-eval')
  })
})

describe('late-hijack guard (synthetic #51)', () => {
  it('first-fragment deadline resolves false before the 12s engine race', async () => {
    vi.useFakeTimers()
    try {
      const handlers = {}
      const hls = { on: (ev, fn) => { handlers[ev] = fn } }
      const p = waitForFirstFragment(hls, { FRAG_BUFFERED: 'f', ERROR: 'e' }, vi.fn(), 10_000)
      vi.advanceTimersByTime(10_000)
      await expect(p).resolves.toBe(false)
    } finally { vi.useRealTimers() }
  })
  it('attachHls checks shouldAttach before attachMedia; manifest timeout < race', () => {
    const s = read('../hlsPlayback.js')
    expect(s).toContain('shouldAttach')
    expect(s.indexOf('!shouldAttach()')).toBeLessThan(s.indexOf('hls.attachMedia(audio)'))
    expect(s).toContain('FETCH_TIMEOUT_MS = 8_000')
    const engine = read('../../player/useAudioEngine.js')
    expect(engine).toContain('hlsRaceOpen = false')
    expect(engine).toContain('shouldAttach: () => hlsRaceOpen')
  })
})

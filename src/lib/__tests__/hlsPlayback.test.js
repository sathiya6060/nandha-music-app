import { describe, it, expect, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  b64ToBytes, withKeyUri, markNoHls, isKnownNoHls, resetHlsState, HLS_KEY_PLACEHOLDER,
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

describe('wiring contracts', () => {
  it('engine tries HLS only for signed-in signed tracks and falls back to MP3', () => {
    const s = read('../../player/useAudioEngine.js')
    expect(s).toContain("isSignedTrack(trackToLoad) && !guestRef.current")
    expect(s).toContain('if (!url && !hlsAttached) url = await resolvePlayableUrl')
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

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// Regression lock (22 Dec 2026): synthetic signed-playback.spec.js run
// 51115562581 got HTTP 200 from get-audio-url yet audio.src stayed empty
// ('none'). Root cause: onFatal retried attachSrcImpl without skipHls,
// re-entering attachHls instead of falling back to the signed MP3 URL.
describe('HLS onFatal falls back to signed MP3', () => {
  it('attachSrcImpl accepts skipHls, guards attachHls, and sets skipHls on onFatal', () => {
    const s = readFileSync('src/player/useAudioEngine.js', 'utf8')
    expect(s).toContain('skipHls = false')
    expect(s).toContain('if (!url && !skipHls && isSignedTrack(trackToLoad) && !guestRef.current)')
    expect(s).toContain('silent: true, skipHls: true })')
  })
})
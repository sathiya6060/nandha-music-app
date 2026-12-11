import { describe, it, expect } from 'vitest'
import { isNative, nativePlaybackStart, installNativeBackButton } from '../nativePlayback.js'
describe('nativePlayback web no-op', () => {
  it('not native on web', () => { expect(isNative()).toBe(false) })
  it('start/back no-op', async () => {
    expect(await nativePlaybackStart('x')).toBe(false)
    expect(await installNativeBackButton()).toBe(false)
  })
})

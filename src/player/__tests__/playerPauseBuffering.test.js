// Pause-during-buffering regression (v1.2.53) source-contract gate.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
const src = readFileSync(new URL('../PlayerContext.jsx', import.meta.url), 'utf8')
describe('pause during buffering gate', () => {
  it('records pending pause while loading outside grace', () => {
    expect(src).toContain('pendingPauseRef.current = !pendingPauseRef.current')
  })
  it('applies pending pause in onPlaying', () => {
    const onPlaying = src.slice(src.indexOf('const onPlaying'))
    expect(onPlaying).toContain('pendingPauseRef.current = false')
    expect(onPlaying).toContain('.pause()')
  })
  it('keeps double-tap grace', () => {
    expect(src).toContain('DOUBLE_TAP_GRACE_MS')
  })
})

// P1 batch 1 (5 Dec 2026 audit): minutes sleep timer crash.
// PlayerContext duplicated the hook-owned countdown and referenced
// sleepRemainingMs/setSleepRemainingSec, which do not exist there —
// arming a minutes timer threw ReferenceError in the provider.
import { describe, it, expect } from 'vitest'
import './playerTestMocks.js'
import { renderPlayerProvider } from '../../lib/__tests__/testHelpers.js'

describe('PlayerProvider minutes sleep timer (P1-2)', () => {
  it('arms a 5-minute timer and counts down without throwing', async () => {
    const rendered = await renderPlayerProvider()
    try {
      await rendered.act(async () => {
        rendered.player.setSleepTimer(5)
        await new Promise((r) => setTimeout(r, 1100))
      })
      expect(rendered.player.sleepTimer?.mode).toBe('minutes')
      expect(rendered.player.sleepTimer?.minutes).toBe(5)
      expect(rendered.player.sleepRemainingSec).toBeGreaterThanOrEqual(298)
      expect(rendered.player.sleepRemainingSec).toBeLessThanOrEqual(300)
      await rendered.act(async () => {
        rendered.player.clearSleepTimer()
      })
      expect(rendered.player.sleepTimer).toBeNull()
      expect(rendered.player.sleepRemainingSec).toBe(0)
    } finally {
      await rendered.cleanup()
    }
  })
})

// Monitoring smoke (item #4).
//
// The app must boot with monitoring OFF (the default build has no
// DSN) and send no Sentry traffic; the same spec runs against a
// DSN build (E2E_EXPECT_SENTRY=1, built with VITE_SENTRY_DSN set)
// and asserts the SDK initialised instead. Either way the release
// in window.nandhaMonitoring must be the running build id, never
// empty. Runs against `vite preview` like the rest of the suite.
import { test, expect } from './gate.js'
import { detectMode, dismissCookies, expectNoDemoWords } from './mode.js'

const expectSentry = process.env.E2E_EXPECT_SENTRY === '1'

test.describe('monitoring smoke', () => {
  test('app boots and monitoring state matches the build', async ({ page }) => {
    const sentryRequests = []
    page.on('request', (req) => {
      if (new URL(req.url()).hostname.endsWith('.sentry.io')) sentryRequests.push(req.url())
    })
    const mode = await detectMode(page)
    expect(mode).toMatch(/backend|unconfigured/)
    await dismissCookies(page)
    await expectNoDemoWords(page, 'home')

    const status = await page.evaluate(() => window.nandhaMonitoring?.getStatus?.())
    expect(status, 'window.nandhaMonitoring.getStatus() must exist').toBeTruthy()
    expect(typeof status.release).toBe('string')
    expect(status.release.length).toBeGreaterThan(0)

    if (expectSentry) {
      expect(status.enabled).toBe(true)
      expect(status.release).not.toBe('unknown')
    } else {
      expect(status.enabled).toBe(false)
      expect(sentryRequests).toEqual([])
    }
  })
})

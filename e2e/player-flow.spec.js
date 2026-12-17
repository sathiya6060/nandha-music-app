// Player flow gate (v1.2.42): the core controls must really do something at
// phone (390) and desktop (1440). Before this, no E2E clicked Pause / Next /
// Previous, and a Home track card started a ONE-track queue so Next and
// Previous stayed disabled (fixed in the same PR; this test fails without
// that fix).
import { test, expect } from './gate.js'
import { TRACK_TA, detectMode, dismissCookies, suppressAartiAlarm, waitForRouteSettled } from './mode.js'

const VIEWPORTS = [
  { name: 'phone-390', width: 390, height: 844 },
  { name: 'desktop-1440', width: 1440, height: 900 },
]

for (const vp of VIEWPORTS) {
  test(`player flow: card play, pause, next, previous @ ${vp.name}`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await suppressAartiAlarm(page)
    await detectMode(page)
    await dismissCookies(page)
    await page.goto('/')
    await waitForRouteSettled(page, 'home')
    await expect(page.getByRole('button', { name: TRACK_TA }).first()).toBeVisible({ timeout: 30000 })
    // A track CARD (Popular / Daily Mix): its queue is the whole section.
    await page.locator('.track-card__play-btn').first().click()
    const bar = page.locator('.player-bar')
    await expect(bar).toBeVisible()
    await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible({ timeout: 15000 })
    // The player ignores a Pause tap inside its double-tap grace window
    // (PR #17, by design), so wait it out like a real listener would.
    await page.waitForTimeout(1500)
    await bar.getByRole('button', { name: 'Pause' }).click()
    await expect(bar.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
    await bar.getByRole('button', { name: 'Play', exact: true }).click()
    await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible()
    await page.waitForTimeout(1500)
    const next = bar.getByRole('button', { name: 'Next' })
    const prev = bar.getByRole('button', { name: 'Previous' })
    await expect(next).toBeEnabled()
    const before = await bar.innerText()
    await next.click()
    await expect(bar).toBeVisible()
    await expect.poll(async () => bar.innerText(), { timeout: 10000 }).not.toBe(before)
    await prev.click()
    await expect(bar).toBeVisible()
    await expect.poll(async () => bar.innerText(), { timeout: 10000 }).toBe(before)
  })
}

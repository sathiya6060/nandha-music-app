// Protection gates E2E (v1.2.39, owner 17 Dec 2026): the three
// live gaps from the full-cover audit, gated forever —
// 1. search result while typing, Enter illama
// 2. mobile CLS home + /press < 0.05 (layout-shift observer)
// 3. every rendered <img> has alt, every guest route
// Zero-console/network gate (gate.js) applies on top.
import { test, expect } from './gate.js'
import { TRACK_TA, detectMode, dismissCookies, suppressAartiAlarm } from './mode.js'

test.beforeEach(async ({ page }) => {
  await suppressAartiAlarm(page)
  await detectMode(page)
  await dismissCookies(page)
})

test('search shows result while typing, no Enter', async ({ page }) => {
  await page.goto('/search')
  const input = page.locator('#main input[type="search"]')
  await input.click()
  await input.pressSequentially('vaazhvinil', { delay: 40 })
  // No Enter pressed: debounce (300ms) alone must surface the result.
  await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 30000 })
})

async function measureCls(page, route) {
  await page.addInitScript(() => {
    window.__cls = 0
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) window.__cls += entry.value
      }
    }).observe({ type: 'layout-shift', buffered: true })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(route)
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(1500)
  return page.evaluate(() => window.__cls || 0)
}

test('mobile home CLS < 0.05', async ({ page }) => {
  const cls = await measureCls(page, '/')
  expect(cls, `home mobile CLS ${cls}`).toBeLessThan(0.05)
})

test('mobile press CLS < 0.05', async ({ page }) => {
  const cls = await measureCls(page, '/press')
  expect(cls, `press mobile CLS ${cls}`).toBeLessThan(0.05)
})

test('every rendered img has alt on guest routes', async ({ page }) => {
  for (const route of ['/', '/search', '/discover', '/library', '/epk', '/login']) {
    await page.goto(route)
    await page.waitForTimeout(500)
    const missing = await page.evaluate(() =>
      [...document.images]
        .filter((img) => !img.hasAttribute('alt'))
        .map((img) => img.currentSrc || img.src),
    )
    expect(missing, `img without alt on ${route}`).toEqual([])
  }
})

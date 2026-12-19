// Gaps gate (v1.2.53): deploy proof, logo bare-N, console 0/0, LCP budget.
import { test, expect } from '@playwright/test'
test.describe('gaps gate', () => {
  test('deploy proof: version.json has version and buildId', async ({ request }) => {
    const res = await request.get('/version.json')
    expect(res.ok()).toBeTruthy()
    const body = await res.json()
    expect(body.version).toMatch(/^\d+\.\d+\.\d+$/)
    expect(String(body.buildId || '').length).toBeGreaterThan(3)
  })
  test('logo bare-N check: header uses bare N, no lockup', async ({ page }) => {
    await page.goto('/')
    const header = page.locator('header').first()
    await expect(header).toBeVisible()
    const srcs = await header.locator('img').evaluateAll((imgs) => imgs.map((i) => i.getAttribute('src') || ''))
    expect(srcs.some((s) => s.includes('nandha-logo-192.png')), 'bare N logo in header: ' + srcs.join(',')).toBeTruthy()
    expect(srcs.some((s) => s.includes('nandha-lockup')), 'no lockup in header').toBeFalsy()
  })
  test('console 0/0 on home', async ({ page }) => {
    const errors = []
    const warnings = []
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); if (m.type() === 'warning') warnings.push(m.text()) })
    page.on('pageerror', (e) => errors.push(String(e)))
    await page.goto('/')
    await expect(page.locator('main')).toBeVisible()
    await page.waitForTimeout(1500)
    expect(errors, 'console errors').toEqual([])
    expect(warnings, 'console warnings').toEqual([])
  })
  test('LCP budget under 4000ms on home', async ({ page }) => {
    await page.addInitScript(() => {
      window.__lcp = 0
      new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__lcp = e.startTime }).observe({ type: 'largest-contentful-paint', buffered: true })
    })
    await page.goto('/')
    await expect(page.locator('main')).toBeVisible()
    await page.waitForTimeout(2000)
    const lcp = await page.evaluate(() => window.__lcp || 0)
    expect(lcp, 'LCP ms').toBeGreaterThan(0)
    expect(lcp, 'LCP ms').toBeLessThan(4000)
  })
})

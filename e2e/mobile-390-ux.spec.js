// Mobile 390px UX gate (v1.2.53): overflow, bottom-nav fit, tap targets, clipped text.
import { test, expect } from '@playwright/test'
const ROUTES = ['/', '/search', '/library', '/settings']
test.describe('mobile 390 UX gate', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  for (const route of ROUTES) {
    test(route + ' no horizontal overflow at 390px', async ({ page }) => {
      await page.goto(route)
      await expect(page.locator('main')).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, 'horizontal overflow on ' + route).toBeLessThanOrEqual(1)
    })
  }
  test('bottom nav fits, tap targets and text not clipped', async ({ page }) => {
    await page.goto('/')
    const nav = page.locator('.bottom-nav')
    await expect(nav).toBeVisible()
    const box = await nav.boundingBox()
    expect(box).not.toBeNull()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(391)
    expect(box.y + box.height).toBeLessThanOrEqual(845)
    const links = nav.locator('a, button')
    const count = await links.count()
    expect(count).toBeGreaterThanOrEqual(3)
    for (let i = 0; i < count; i++) {
      const b = await links.nth(i).boundingBox()
      if (!b) continue
      expect(b.height, 'tap target height').toBeGreaterThanOrEqual(40)
      expect(b.width, 'tap target width').toBeGreaterThanOrEqual(40)
    }
    const clipped = await nav.evaluate((el) => Array.from(el.querySelectorAll('*')).filter((n) => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflow === 'visible').length)
    expect(clipped, 'clipped nav text nodes').toBe(0)
  })
})

// E2E — item 17: release scheduling surfaces (no sign-in).
// Guest-safe checks that run in both environments (see e2e/mode.js):
//  - /submit asks a guest to sign in (no backend needed).
//  - /admin/review and /admin/royalties redirect a guest to /login.
// Backend-only checks (skip in CI): the Track page copy-link button,
// and an expired preview link on an unknown slug showing the expired
// state instead of the track (or a crash).
import { test, expect } from '@playwright/test'
import { detectMode, dismissCookies } from './mode.js'

test.beforeEach(async ({ page }) => {
  await detectMode(page)
  await dismissCookies(page)
})

test('/submit asks a guest to sign in', async ({ page }) => {
  await page.goto('/submit')
  await expect(page.getByRole('heading', { name: 'Submit a track' })).toBeVisible({ timeout: 30000 })
  await expect(page.getByText('Sign in to submit a track')).toBeVisible()
  // Two "Sign in" links render (top-bar auth button + this page's
  // button) — scope to the page content.
  await expect(page.locator('#main').getByRole('link', { name: 'Sign in' })).toBeVisible()
})

test('/admin/review redirects a guest to /login', async ({ page }) => {
  await page.goto('/admin/review')
  await expect(page).toHaveURL(/\/login/, { timeout: 30000 })
})

test('/admin/royalties redirects a guest to /login', async ({ page }) => {
  await page.goto('/admin/royalties')
  await expect(page).toHaveURL(/\/login/, { timeout: 30000 })
})

test('track page has a copy-link button', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — error state instead')
  await page.goto('/track/vaazhvinil-orumurayenum')
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible({ timeout: 30000 })
})

test('expired preview link shows the expired state, not the track', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — error state instead')
  await page.goto('/track/does-not-exist?preview=00000000-0000-0000-0000-000000000000')
  await expect(page.getByRole('heading', { name: 'Preview link expired' })).toBeVisible({ timeout: 30000 })
})

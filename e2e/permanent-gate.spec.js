// Permanent regression gate — core guest flow.
//
// This spec NEVER skips: in CI (no backend) it asserts the honest
// error/empty states; against a configured backend it asserts the
// loaded states. Either way the zero-console/network fixture in
// e2e/gate.js must stay silent, and version.json must carry commit
// provenance. A failure here blocks merge (CI `check` job).
import { test, expect } from './gate.js'
import { LOAD_ERROR, TRACK_TA, dismissCookies, suppressAartiAlarm } from './mode.js'

test.beforeEach(async ({ page }) => {
  await suppressAartiAlarm(page)
})

test('core guest routes render with zero console/network errors', async ({ page }) => {
  await page.goto('/')
  await expect(
    page.getByText(TRACK_TA).first().or(page.getByText(LOAD_ERROR).first()),
  ).toBeVisible({ timeout: 30000 })
  await dismissCookies(page)

  await page.waitForLoadState('networkidle')
  for (const route of [
    '/search',
    '/library',
    '/liked',
    '/playlists',
    '/discover',
    '/login',
    '/forgot-password',
    '/reset-password',
    '/privacy',
    '/terms',
    '/cookies',
    '/settings',
  ]) {
    await page.goto(route)
    await expect(page.locator('main')).toBeVisible()
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow, `horizontal overflow on ${route}`).toBeLessThanOrEqual(1)
    await page.waitForLoadState('networkidle')
  }

  await page.goto('/admin')
  await expect(page).toHaveURL(/\/login/)
})

test('version.json carries commit provenance tied to the Sentry release', async ({
  page,
}) => {
  const response = await page.request.get('/version.json')
  expect(response.status()).toBe(200)
  const version = await response.json()
  expect(version.version).toMatch(/^\d+\.\d+\.\d+$/)
  expect(version.buildId).toBeTruthy()
  expect(version.commitSha).toMatch(/^[0-9a-f]{40}$/)
  expect(version.release).toBe(`nandha-music@${version.commitSha}`)
  expect(version.dirty).not.toBe(true)

  const expectedSha = process.env.EXPECTED_COMMIT_SHA
  if (expectedSha) expect(version.commitSha).toBe(expectedSha.toLowerCase())
})

test('home layout boxes fit 390px and 1280px without clipping the shell', async ({
  page,
}) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.goto('/')
    await expect(page.locator('main')).toBeVisible()
    const box = await page.locator('main').boundingBox()
    expect(box).not.toBeNull()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width + 1)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(1)
  }
})

test('settings shows the human app version without horizontal overflow', async ({
  page,
}) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
    await page.goto('/settings')
    const version = page.getByTestId('app-version')
    await expect(version).toBeVisible()
    await expect(version).toContainText(/Version \d+\.\d+\.\d+/)
    const box = await version.boundingBox()
    expect(box).not.toBeNull()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width + 1)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(1)
  }
})

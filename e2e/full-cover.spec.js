// Full-cover E2E (v1.2.37): every guest route + home buttons,
// signed-in listener routes, signed-in admin every section,
// mobile 390 + desktop 1280. Zero-console/network gate (gate.js)
// applies to every page in every test — console error = fail.
import { test, expect, ADMIN, LISTENER } from './gate.js'
import { detectMode, dismissCookies, suppressAartiAlarm } from './mode.js'
import { signIn } from './auth.js'

const VIEWPORTS = [
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'desktop-1280', width: 1280, height: 800 },
]
const GUEST_ROUTES = ['/', '/search', '/discover', '/library', '/liked', '/playlists', '/profile', '/submit', '/settings', '/login', '/forgot-password', '/reset-password', '/epk', '/privacy', '/terms', '/cookies', '/refund']
const ADMIN_SECTIONS = [
  '/admin', '/admin/tracks', '/admin/review', '/admin/albums',
  '/admin/artists', '/admin/lyrics', '/admin/playlists', '/admin/users',
  '/admin/analytics', '/admin/royalties', '/admin/settings', '/admin/audit-log', '/admin/tracks/new',
]

async function expectNoOverflow(page, where) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  )
  expect(overflow, `horizontal overflow on ${where}`).toBeLessThanOrEqual(1)
}

test.beforeEach(async ({ page }) => {
  await suppressAartiAlarm(page)
  await detectMode(page)
  await dismissCookies(page)
})

for (const vp of VIEWPORTS) {
  test(`guest every route + home buttons ${vp.name}`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    for (const route of GUEST_ROUTES) {
      await page.goto(route)
      await expect(page.locator('main, body').first()).toBeVisible()
      await expectNoOverflow(page, `${route} ${vp.name}`)
    }
    await page.goto('/')
    const discoverTab = page.getByRole('tab', { name: /discover/i })
    if (await discoverTab.isVisible().catch(() => false)) {
      await discoverTab.click()
      await expect(page.locator('#discover-panel')).toBeVisible()
      await page.getByRole('tab', { name: /for you/i }).click()
      await expect(page.locator('#home-panel')).toBeVisible()
    }
    const play = page.getByRole('button', { name: /^play$/i }).first()
    if (await play.isVisible().catch(() => false)) {
      await play.click()
      const pause = page.getByRole('button', { name: /pause/i }).first()
      await expect(pause).toBeVisible({ timeout: 15000 })
      await pause.click()
    }
  })

  test(`signed-in listener routes ${vp.name}`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await signIn(page, LISTENER)
    for (const route of ['/', '/library', '/playlists', '/profile', '/settings']) {
      await page.goto(route)
      await expect(page.locator('main, body').first()).toBeVisible()
      await expectNoOverflow(page, `${route} ${vp.name}`)
    }
  })

  test(`signed-in admin every section ${vp.name}`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await signIn(page, ADMIN)
    await expect(page).toHaveURL(/\/admin(\/|$)/, { timeout: 30000 })
    for (const section of ADMIN_SECTIONS) {
      await page.goto(section)
      await expect(page.locator('.admin-shell')).toBeVisible({ timeout: 15000 })
      await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 15000 })
      await expectNoOverflow(page, `${section} ${vp.name}`)
    }
  })
}
// v1.2.46 full-cover gate additions: every menu/nav/click flow, search,
// cards, share, next/prev, click-to-play timing. Console zero via gate.js.
for (const vp of VIEWPORTS) {
  test(`gate clicks nav search cards share next/prev ${vp.name}`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await page.goto('/')
    await expect(page.locator('main, body').first()).toBeVisible()
    // nav/menu clicks
    for (const name of [/discover/i, /library/i, /search/i]) {
      const link = page.getByRole('link', { name }).first()
      if (await link.isVisible().catch(() => false)) {
        await link.click()
        await expect(page.locator('main, body').first()).toBeVisible()
        await page.goto('/')
      }
    }
    // search flow
    await page.goto('/search')
    const box = page.getByRole('searchbox').first()
    if (await box.isVisible().catch(() => false)) {
      await box.fill('therum')
      await expect(page.locator('main, body').first()).toBeVisible()
    }
    // cards + click-to-play timing + pause/next/prev/share
    await page.goto('/')
    const play = page.getByRole('button', { name: /^play$/i }).first()
    if (await play.isVisible().catch(() => false)) {
      const started = Date.now()
      await play.click()
      const pause = page.getByRole('button', { name: /pause/i }).first()
      await expect(pause).toBeVisible({ timeout: 15000 })
      expect(Date.now() - started, 'click-to-play <1.5s').toBeLessThan(1500)
      for (const name of [/next/i, /previous|prev/i, /share/i]) {
        const btn = page.getByRole('button', { name }).first()
        if (await btn.isVisible().catch(() => false)) await btn.click()
      }
      await pause.click().catch(() => {})
    }
    const card = page.locator('a[href^="/track/"], a[href^="/album/"], a[href^="/artist/"]').first()
    if (await card.isVisible().catch(() => false)) {
      await card.click()
      await expect(page.locator('main, body').first()).toBeVisible()
    }
  })
}
test('detail routes real slug + unknown 404 shell', async ({ page }) => {
  for (const route of ['/track/therum-therum', '/album/therum-therum', '/artist/nandha', '/playlist/demo', '/mix/demo']) {
    await page.goto(route)
    await page.waitForLoadState('domcontentloaded')
    await expect(page.locator('body')).toBeVisible()
    await expect(page).toHaveTitle(/Nandha Music/)
  }
})

test('Home lazy fallback keeps the footer below the fold without layout shift', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 823 })
  await page.addInitScript(() => {
    window.__homeLayoutShifts = []
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) window.__homeLayoutShifts.push(entry.value)
      }
    }).observe({ type: 'layout-shift', buffered: true })
  })

  let releaseHomeChunk
  let resolveHomeChunkRequest
  const homeChunkRequest = new Promise((resolve) => { resolveHomeChunkRequest = resolve })
  const homeChunkGate = new Promise((resolve) => { releaseHomeChunk = resolve })
  await page.route(/\/assets\/Home-[^/]+\.js$/, async (route) => {
    const response = await route.fetch()
    resolveHomeChunkRequest()
    await homeChunkGate
    await route.fulfill({ response })
  })

  const navigation = page.goto('/')
  try {
    await homeChunkRequest
    const fallback = page.locator('main > [aria-live="polite"]')
    await expect(fallback).toBeVisible()
    const reserve = await fallback.evaluate((element) => ({
      minHeight: Number.parseFloat(getComputedStyle(element).minHeight),
      viewportHeight: window.innerHeight,
      footerTop: document.querySelector('.app-footer').getBoundingClientRect().top,
    }))
    expect(reserve.minHeight, 'Home fallback must reserve its loading panel').toBeGreaterThanOrEqual(reserve.viewportHeight + 2050)
    expect(reserve.footerTop, 'the lazy Home fallback must reserve its downstream content').toBeGreaterThanOrEqual(823)
  } finally {
    releaseHomeChunk()
  }

  await navigation
  await expect(page.locator('.home-tabs')).toBeVisible()
  await page.waitForTimeout(1000)
  const shifts = await page.evaluate(() => window.__homeLayoutShifts)
  expect(shifts.reduce((total, shift) => total + shift, 0), 'Home CLS while its lazy chunk and catalog resolve').toBeLessThanOrEqual(0.08)
})

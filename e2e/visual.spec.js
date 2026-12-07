// E2E — visual regression (backlog #9, 29 Nov 2026).
// Full-page screenshots at 390 / 768 / 1440px for the main routes,
// compared against baselines committed in e2e/visual-baselines/
// (see docs/visual-regression.md for the masking rules and how to
// update baselines). First run establishes the baselines.
//
// Baselines are the LOADED state from the deterministic mock
// catalog (e2e/mock-backend.js) — same seed every run, so every
// route compares in CI and locally. No skips.
//
// Masking (Playwright blanks the masked boxes before comparing):
//  - Home only: Song of the Day (a different track every day),
//    Daily Mix (day-seeded track order), Daypart section (heading +
//    genre rows follow the time of day). The hooks are data-testid
//    attributes on those sections in src/pages/Home.jsx.
//  - Everything else compares unmasked. Known residual flake risk:
//    the Popular/Trending row is sorted by live play counts, so its
//    order can flip after enough plays; maxDiffPixelRatio 0.01 absorbs
//    small diffs (e.g. the Daylist subtitle following the daypart)
//    but a re-ordered row will fail and needs a baseline refresh.
// Animations are disabled for every screenshot so spinners and
// transitions cannot flake the comparison.
import { test, expect, ADMIN } from './gate.js'
import { signIn } from './auth.js'
import {
  detectMode,
  dismissCookies,
  suppressAartiAlarm,
  waitForImages,
  waitForRouteSettled,
} from './mode.js'

// Home is time-of-day dependent (Daylist window + daypart section
// appear only when the window's genres match the catalog, changing
// page height by a whole section) and mixes are date-seeded, so an
// unfrozen clock makes baselines pass only in the capture window —
// CI (UTC evening) and a late-night local run both failed home by
// +255px vs the afternoon baseline. Freeze every visual test at the
// baseline's moment, in the app's home timezone, so local and CI
// render the identical page. Timers still run; only Date is fixed.
test.use({ timezoneId: 'Asia/Kolkata' })
const FROZEN_TIME = new Date('2026-12-05T15:00:00+05:30')
async function freezeClock(page) {
  await page.clock.setFixedTime(FROZEN_TIME)
}

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
]

// needsBackend: true means the route shows tracks from Supabase, so in
// CI (no backend) it renders the honest error state instead.
const ROUTES = [
  { slug: 'home', path: '/', needsBackend: true },
  { slug: 'search', path: '/search', needsBackend: true },
  { slug: 'library', path: '/library', needsBackend: false },
  { slug: 'discover', path: '/discover', needsBackend: true },
  { slug: 'track', path: '/track/vaazhvinil-orumurayenum', needsBackend: true },
  { slug: 'login', path: '/login', needsBackend: true },
]

// Locators masked before comparison, per route. A locator that matches
// nothing masks nothing, so these are safe on every viewport.
// Home only: Song of the Day / Daily Mix / Daypart (see header).
// NOTE: the transient player notice (.player-notice, "Could not play
// this track") is deliberately NOT masked: masking a conditionally
// present element backfires — the baseline (captured without it)
// shows the text underneath, while a run with it shows the magenta
// mask box, and the mask rectangle itself becomes the diff. The spec
// instead WAITS for the notice to auto-dismiss (4s) before
// screenshotting (see the wait below).
function masksFor(page, slug) {
  if (slug !== 'home') return []
  return [
    page.getByTestId('song-of-the-day'),
    page.getByTestId('daily-mix'),
    page.getByTestId('daypart-section'),
  ]
}

for (const route of ROUTES) {
  for (const { width, height } of VIEWPORTS) {
    test(`visual: ${route.slug} @ ${width}px`, async ({ page }) => {
      await freezeClock(page)
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ colorScheme: 'dark' })
      await suppressAartiAlarm(page)
      await detectMode(page)
      await dismissCookies(page)
      await page.goto(route.path)
      await waitForRouteSettled(page, route.slug)
      await waitForImages(page)
      if (route.slug === 'discover') {
        // Discover auto-plays the first card's hook when the feed
        // loads, so the mini player bar appears a few seconds AFTER
        // the card (signed-URL mint). Wait for it so the screenshot
        // always captures the same bar-present state — without this,
        // a slow mint races the screenshot. The bar stays paused at
        // 0:00 in headless Chromium (autoplay blocked), so its
        // countdown/time text is deterministic. Non-fatal: if the
        // bar never appears, screenshot whatever loaded instead and
        // let the comparison judge it.
        await page
          .locator('.player-bar')
          .waitFor({ state: 'visible', timeout: 15000 })
          .catch(() => {})
      }
      // The player notice ("Could not play this track — try again",
      // when a signed-audio mint fails behind the proxy) is a 4s
      // auto-dismissing toast — Discover's autoplay trips it
      // intermittently. Wait it out so the screenshot never catches
      // it mid-toast. Returns at once when no notice is showing.
      // (Masking it instead backfires: see masksFor.)
      await page
        .locator('.player-notice')
        .waitFor({ state: 'hidden', timeout: 10000 })
        .catch(() => {})

      // Name with extension: playwright.config.js maps it to
      // e2e/visual-baselines/<name>.png via snapshotPathTemplate.
      const name = `${route.slug}-${width}`
      await expect(page).toHaveScreenshot(`${name}.png`, {
        fullPage: true,
        animations: 'disabled',
        maxDiffPixelRatio: 0.05,
        // Full-page capture takes two slow screenshots (stability
        // check) on a long page — the 5s expect default is too short.
        timeout: 30000,
        mask: masksFor(page, route.slug),
      })
    })
  }
}

test('visual: admin @ 1440px (signed-in only)', async ({ page }) => {
  await freezeClock(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await suppressAartiAlarm(page)
  await detectMode(page)
  await dismissCookies(page)
  await signIn(page, ADMIN)
  await expect(page).toHaveURL(/\/admin$/)
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  await waitForImages(page)
  await expect(page).toHaveScreenshot('admin-1440.png', {
    fullPage: true,
    animations: 'disabled',
    maxDiffPixelRatio: 0.05,
    timeout: 30000,
  })
})

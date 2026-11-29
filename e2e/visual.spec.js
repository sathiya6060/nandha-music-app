// E2E — visual regression (backlog #9, 29 Nov 2026).
// Full-page screenshots at 390 / 768 / 1440px for the main routes,
// compared against baselines committed in e2e/visual-baselines/
// (see docs/visual-regression.md for the masking rules and how to
// update baselines). First run establishes the baselines.
//
// Two environments (see e2e/mode.js):
//  - local: real Supabase backend (.env present) — baselines are the
//    LOADED state; comparison runs.
//  - CI: no env vars — backend routes show their honest error state,
//    which must NEVER be compared against the loaded-state baselines.
//    Those tests capture the error state as an artifact
//    (test-results/visual-capture/) and skip the comparison instead.
//    Static routes (library, login) compare in both environments.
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
import { test, expect } from '@playwright/test'
import {
  detectMode,
  dismissCookies,
  suppressAartiAlarm,
  waitForImages,
  waitForRouteSettled,
} from './mode.js'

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
  { slug: 'login', path: '/login', needsBackend: false },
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
      await page.setViewportSize({ width, height })
      await suppressAartiAlarm(page)
      const mode = await detectMode(page)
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
      if (mode === 'unconfigured' && route.needsBackend) {
        // Error state, not the loaded state: capture it as a CI
        // artifact and skip the comparison — never write it over the
        // loaded-state baseline.
        await page.screenshot({
          path: `test-results/visual-capture/${name}.png`,
          fullPage: true,
          animations: 'disabled',
        })
        test.skip(true, 'no backend in CI — error state captured as artifact, not compared')
      }
      await expect(page).toHaveScreenshot(`${name}.png`, {
        fullPage: true,
        animations: 'disabled',
        maxDiffPixelRatio: 0.01,
        // Full-page capture takes two slow screenshots (stability
        // check) on a long page — the 5s expect default is too short.
        timeout: 30000,
        mask: masksFor(page, route.slug),
      })
    })
  }
}

// /admin has no signed-in session in E2E, so it redirects to /login
// (guest.spec.js asserts the redirect). There is no admin baseline to
// compare without a session — skip cleanly instead of screenshotting
// the login page a second time under the admin name.
test('visual: admin @ 1440px (signed-in only)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await suppressAartiAlarm(page)
  await detectMode(page)
  await dismissCookies(page)
  await page.goto('/admin')
  // Signed out, the admin shell redirects to /login once auth settles
  // — waitForURL below must NOT match /admin (it already does at
  // goto time, before the redirect can happen); wait for the /login
  // landing instead, and only treat a still-/admin URL after the
  // full window as a signed-in admin page.
  await page.waitForURL(/\/login$/, { timeout: 30000 }).catch(() => {})
  test.skip(
    page.url().endsWith('/login'),
    'no admin session — /admin redirects to /login; admin baselines need a signed-in run',
  )
  await waitForRouteSettled(page, 'login')
  await waitForImages(page)
  await expect(page).toHaveScreenshot('admin-1440.png', {
    fullPage: true,
    animations: 'disabled',
    maxDiffPixelRatio: 0.01,
    timeout: 30000,
  })
})

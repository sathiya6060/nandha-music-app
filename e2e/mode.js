// Shared E2E helpers — Nandha Music (PR #18, 28 Nov 2026).
//
// The suite runs in two environments:
//  - local: real Supabase backend (.env present) — real tracks load.
//  - CI: no env vars — the Supabase client is null, fetchers throw,
//    and pages show their honest error state, never demo data.
// detectMode() navigates to Home once per worker and caches which
// environment this run is in, so backend-only tests can skip in CI
// instead of asserting tracks that cannot exist there.
import { expect } from '@playwright/test'

export const TRACK_TA = 'வாழ்வினில் ஒருமுறையேனும்'
// Home's honest error text when the catalog read fails. The locale
// string uses a curly apostrophe (Couldn’t), so match either quote.
export const LOAD_ERROR = /couldn.t load the music/i
// Track/detail pages use the shared load-failed copy.
export const LOAD_FAILED = /Could not load — please try again/i

let cachedMode = null

export async function detectMode(page) {
  // Always navigate: the mode cache is per-worker, but each test gets
  // a FRESH page — returning the cached mode without navigating left
  // later tests on about:blank (their Home assertions then timed out
  // after 30s). The race below runs only on the first call.
  await page.goto('/')
  if (cachedMode) return cachedMode
  // 30s race budget — fits inside the 60s test timeout in
  // playwright.config.js (goto + race ≈ 35s worst case), so a page
  // that never settles still returns (as 'unconfigured') instead of
  // killing the calling test in beforeEach. Do not raise it without
  // raising the test timeout too.
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    if (await page.getByText(TRACK_TA).first().isVisible().catch(() => false)) {
      cachedMode = 'backend'
      return cachedMode
    }
    if (await page.getByText(LOAD_ERROR).first().isVisible().catch(() => false)) {
      cachedMode = 'unconfigured'
      return cachedMode
    }
    await page.waitForTimeout(500)
  }
  cachedMode = 'unconfigured'
  return cachedMode
}

export async function dismissCookies(page) {
  const accept = page.getByRole('button', { name: 'Accept' })
  if (await accept.isVisible().catch(() => false)) await accept.click()
}

// Suppress the Aarti alarm for one test page (visual + a11y specs
// only): on a fresh profile the default 06:00 alarm is already due,
// so the app-shell watcher would auto-play a devotional song 30s
// after load and pop the mini player bar into screenshots / axe runs
// nondeterministically (it depends on how long the feed took to
// load). Seeding the "fired today" flag keeps the alarm from firing
// while leaving the displayed alarm time at its default — this is
// test determinism, not a product change: the alarm behaviour itself
// is unchanged. Must run BEFORE the first goto in the test.
export async function suppressAartiAlarm(page) {
  await page.addInitScript(() => {
    try {
      const d = new Date()
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      localStorage.setItem('nandha-aarti-fired', key)
    } catch {
      // storage unavailable — the alarm may fire; the test still runs
    }
  })
}

// Wait until a route has rendered its loaded content OR its honest
// error state (never a bare skeleton): Home/Search/Discover/Track show
// the track title when the backend answers and LOAD_ERROR/LOAD_FAILED
// when it does not; Library/Login render static headings. Returns
// after `timeout` without throwing — the caller screenshots / audits
// whatever state the page reached.
//
// Route-aware, because a generic "something visible" check settles
// too early: Search's input renders while the genre tiles are still
// a skeleton, and Discover's heading never renders while the feed is
// "Loading…", so those routes wait for their own loaded signals
// (genre tiles / discover card) or their empty/error states.
export const NO_RESULTS = /No results found/i

export async function waitForRouteSettled(page, slug, timeout = 30000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    let settled = false
    if (slug === 'search') {
      settled =
        (await page.locator('.browse-tile__name').first().isVisible().catch(() => false)) ||
        (await page.getByText(NO_RESULTS).first().isVisible().catch(() => false)) ||
        (await page.getByText(LOAD_ERROR).first().isVisible().catch(() => false))
    } else if (slug === 'discover') {
      settled =
        (await page.locator('.discover-card').first().isVisible().catch(() => false)) ||
        (await page.getByText(NO_RESULTS).first().isVisible().catch(() => false)) ||
        (await page.getByText(LOAD_FAILED).first().isVisible().catch(() => false))
    } else {
      settled =
        (await page.getByText(TRACK_TA).first().isVisible().catch(() => false)) ||
        (await page.getByText(LOAD_ERROR).first().isVisible().catch(() => false)) ||
        (await page.getByText(LOAD_FAILED).first().isVisible().catch(() => false)) ||
        (await page.getByRole('heading', { name: 'Your Library' }).isVisible().catch(() => false)) ||
        (await page.locator('input[type="email"]').first().isVisible().catch(() => false))
    }
    if (settled) return
    await page.waitForTimeout(500)
  }
}

// Covers are lazy-loaded remote images: give them a chance to arrive
// before a full-page screenshot, but never fail the test if one stalls
// (a missing cover is a product issue, not a screenshot issue).
export async function waitForImages(page, timeout = 15000) {
  await page
    .evaluate(async (ms) => {
      const deadline = Date.now() + ms
      const pending = () => [...document.images].filter((img) => !img.complete)
      while (Date.now() < deadline && pending().length > 0) {
        await new Promise((r) => setTimeout(r, 250))
      }
    }, timeout)
    .catch(() => {})
}

// No demo/fallback wording may appear in the rendered page text.
export async function expectNoDemoWords(page, where) {
  const text = await page.locator('body').innerText()
  expect(text, `demo/fallback wording on ${where}`).not.toMatch(/demo|fallback/i)
}

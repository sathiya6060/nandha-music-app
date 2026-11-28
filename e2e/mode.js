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

// No demo/fallback wording may appear in the rendered page text.
export async function expectNoDemoWords(page, where) {
  const text = await page.locator('body').innerText()
  expect(text, `demo/fallback wording on ${where}`).not.toMatch(/demo|fallback/i)
}

// E2E — server-side search (item 18, 29 Nov 2026).
// Tamil query, Latin (transliterated) query, no-results
// suggestions, and guest recents (localStorage).
//
// The mock backend answers search_tracks/search_suggestions RPCs
// over the seeded catalog (e2e/mock-backend.js) — no skips.
import { test, expect } from './mock-backend.js'
import { TRACK_TA, detectMode, dismissCookies } from './mode.js'

test.beforeEach(async ({ page }) => {
  await detectMode(page)
  await dismissCookies(page)
})

async function searchFor(page, text) {
  await page.goto('/search')
  await page.locator('#main input[type="search"]').fill(text)
  // Debounce (300ms) + server RPC or catalog fallback.
  await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 30000 })
}

test('Tamil query finds the track', async ({ page }) => {
  await searchFor(page, 'வாழ்வினில்')
})

test('Latin transliterated query finds the Tamil track', async ({ page }) => {
  await searchFor(page, 'vaazhvinil')
})

test('no-results query shows suggestions, not a dead end', async ({ page }) => {
  await page.goto('/search')
  await page.locator('#main input[type="search"]').fill('zzzzqqq')
  // Empty state first, then the suggestions section (did-you-mean
  // when the server answers, popular tracks from the fallback).
  await expect(page.getByText(/No results for/i).first()).toBeVisible({ timeout: 30000 })
  await expect(
    page.getByText(/Did you mean|Popular right now/i).first(),
  ).toBeVisible({ timeout: 30000 })
  await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 30000 })
})

test('guest recent searches persist in localStorage', async ({ page }) => {
  await searchFor(page, 'Vaazhvinil')
  // Back to the empty query: the settled search is in recents.
  await page.locator('#main input[type="search"]').fill('')
  await expect(page.getByText('Recent searches').first()).toBeVisible({ timeout: 30000 })
  await expect(page.getByRole('button', { name: 'Vaazhvinil' }).first()).toBeVisible()
  const stored = await page.evaluate(() => localStorage.getItem('nandha-recent-searches'))
  expect(stored || '').toContain('Vaazhvinil')
})

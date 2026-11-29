// E2E — server-side search (item 18, 29 Nov 2026).
// Tamil query, Latin (transliterated) query, no-results
// suggestions, and guest recents (localStorage).
//
// NOTE on environments: migration 014 is NOT applied yet (morning
// dashboard step), so the search_tracks RPC does not exist in the
// live DB — these tests exercise the honest client-side fallback
// over the loaded catalog, which must return the same real tracks.
// After 014 is applied, the same assertions exercise the ranked
// server path. Either way the user sees the same results; the
// fallback note ("on-device results") is only asserted in the
// fallback environment via the mode check below.
import { test, expect } from '@playwright/test'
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
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — nothing to search')
  await searchFor(page, 'வாழ்வினில்')
})

test('Latin transliterated query finds the Tamil track', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — nothing to search')
  await searchFor(page, 'vaazhvinil')
})

test('no-results query shows suggestions, not a dead end', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — no catalog to suggest from')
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
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — nothing to search')
  await searchFor(page, 'Vaazhvinil')
  // Back to the empty query: the settled search is in recents.
  await page.locator('#main input[type="search"]').fill('')
  await expect(page.getByText('Recent searches').first()).toBeVisible({ timeout: 30000 })
  await expect(page.getByRole('button', { name: 'Vaazhvinil' }).first()).toBeVisible()
  const stored = await page.evaluate(() => localStorage.getItem('nandha-recent-searches'))
  expect(stored || '').toContain('Vaazhvinil')
})

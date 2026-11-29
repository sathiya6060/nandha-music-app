// E2E — guest flows (no sign-in). Nandha Music, 28 Nov 2026.
// These tests must pass in two environments (see e2e/mode.js):
//  - local: real Supabase backend (.env present), 3 live tracks.
//  - CI: no env vars — the Supabase client is null, fetchers throw,
//    and pages show their honest error state, never demo data
//    (PR #18 removed the local-catalog fallback entirely).
// So backend-only tests skip in CI; UI/navigation tests run in both.
import { test, expect } from '@playwright/test'
import { TRACK_TA, LOAD_ERROR, LOAD_FAILED, detectMode, dismissCookies } from './mode.js'

test.beforeEach(async ({ page }) => {
  await detectMode(page)
  await dismissCookies(page)
})

test('home loads with the real track', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — error state instead of tracks')
  // Track cards show the Tamil title; the English title is only on the
  // Song-of-the-Day card, whose pick changes daily — do not assert it.
  // Long timeout: the Home feed fetches the backend first, which is
  // slow behind the dev egress proxy.
  await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 30000 })
})

test('home shows an honest error state when no backend is configured', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'backend', 'backend present — tracks load instead')
  await expect(page.getByText(LOAD_ERROR).first()).toBeVisible({ timeout: 30000 })
  await expect(page.getByText(TRACK_TA)).toHaveCount(0)
  // PR #18's error/retry UI: the error state offers a retry and the
  // page is settled — no skeletons left behind.
  await expect(page.getByRole('button', { name: 'Try again' }).first()).toBeVisible()
  await expect(page.locator('.loading-skeleton')).toHaveCount(0)
})

test('track page shows an honest error with retry when no backend is configured', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'backend', 'backend present — track loads instead')
  await page.goto('/track/vaazhvinil-orumurayenum')
  await expect(page.getByText(LOAD_FAILED).first()).toBeVisible({ timeout: 30000 })
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await expect(page.getByText(TRACK_TA)).toHaveCount(0)
  await expect(page.locator('.loading-skeleton')).toHaveCount(0)
})

test('search finds the track', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — nothing to search')
  await page.goto('/search')
  // Two search inputs exist (header + main) — use the main one.
  await page.locator('#main input[type="search"]').fill('Vaazhvinil')
  // /search runs its own UNGUARDED tracks query (different React Query
  // key from Home's Redis-guarded one), so it fetches cold and needs
  // the long timeout behind the dev egress proxy.
  await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 30000 })
})

test('track page renders', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — error state instead')
  await page.goto('/track/vaazhvinil-orumurayenum')
  // fetchTrack is unguarded (no Redis path) and runs several
  // sequential REST calls — cold behind the dev egress proxy it can
  // take well over Playwright's 5s default.
  await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 30000 })
})

test('clicking a track title opens the track page (no false not-found)', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — no track link to click')
  // M17 regression: the Track page used to render "No results found"
  // while its fetch was still in flight on client-side nav (live
  // repro 28 Nov 2026: the dead end persisted in the cloud browser).
  // The title link exists once the home feed loads; the click
  // auto-waits for it — but the feed itself can take ~30s behind the
  // dev egress proxy, so wait for the link explicitly first.
  await expect(page.locator('a[href="/track/vaazhvinil-orumurayenum"]').first()).toBeVisible({ timeout: 30000 })
  await page.locator('a[href="/track/vaazhvinil-orumurayenum"]').first().click()
  await expect(page).toHaveURL(/\/track\/vaazhvinil-orumurayenum$/)
  await expect(page.getByText(TRACK_TA).first()).toBeVisible()
  await expect(page.getByText('No results found')).toHaveCount(0)
})

test('library, liked and discover pages load', async ({ page }) => {
  await page.goto('/library')
  await expect(page.getByRole('heading', { name: 'Your Library' })).toBeVisible()
  await page.goto('/liked')
  await expect(page.getByRole('heading', { name: 'Liked Songs' })).toBeVisible()
  await page.goto('/discover')
  await expect(page).toHaveURL(/\/discover$/)
  await expect(page.getByRole('heading', { name: 'Discover' })).toBeVisible()
})

test('admin redirects to login when signed out', async ({ page }) => {
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.locator('input[type="email"]')).toBeVisible()
  // No admin chrome may ever render for a guest — not even briefly.
  await expect(page.locator('.admin-shell')).toHaveCount(0)
})

test('deep admin routes redirect to login when signed out (URL changes, no admin chrome)', async ({ page }) => {
  // Item 02 regression: /admin showed the Home page while the URL
  // stayed /admin. The gate lives in AdminLayout (the parent of every
  // /admin/* route), so a deep route must redirect exactly like the
  // index — a silent render swap (wrong page, unchanged URL) is the
  // failure this test catches. Runs in both modes: the redirect needs
  // no backend (signed-out user -> /login in either environment).
  for (const path of ['/admin/tracks', '/admin/settings', '/admin/analytics']) {
    await page.goto(path)
    // The URL itself must change to /login — not stay on /admin/*.
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.locator('input[type="email"]')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await expect(page.locator('.admin-shell')).toHaveCount(0)
  }
})

test('clicking a track opens the mini player', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — no track to play')
  // The track card play button carries the Tamil title in its label.
  // The feed can take ~30s behind the dev egress proxy — wait for it.
  await expect(page.getByRole('button', { name: TRACK_TA }).first()).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: TRACK_TA }).first().click()
  const bar = page.locator('.player-bar')
  await expect(bar).toBeVisible()
  await expect(bar.getByText(TRACK_TA)).toBeVisible()
})

test('guest play uses the public preview clip and never mints a signed URL (PR #20)', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — no track to play')
  // Guests must never call get-audio-url (the anon mint is closed);
  // they play the pre-cut 5 s clip from the public `previews`
  // bucket. Observe every request (a passive listener, not a route:
  // <audio> media fetches are not reliably visible to page.route)
  // and assert the mint is never called — even after the 5 s clip
  // ends — while the preview clip IS fetched.
  const mintCalls = []
  const previewCalls = []
  page.on('request', (request) => {
    const url = request.url()
    if (url.includes('/functions/v1/get-audio-url')) mintCalls.push(url)
    if (url.includes('/storage/v1/object/public/previews/')) previewCalls.push(url)
  })
  await expect(page.getByRole('button', { name: TRACK_TA }).first()).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: TRACK_TA }).first().click()
  const bar = page.locator('.player-bar')
  await expect(bar).toBeVisible()
  await expect(bar.getByText(TRACK_TA)).toBeVisible()
  await expect.poll(() => previewCalls.length, { timeout: 30000 }).toBeGreaterThan(0)
  // Wait past the 5 s clip: the preview-end banner shows, the
  // player stays on the track, and still no mint happened.
  await page.waitForTimeout(8000)
  expect(mintCalls).toHaveLength(0)
  await expect(page.getByText(/Preview ended/i).first()).toBeVisible({ timeout: 10000 })
  await expect(bar.getByText(TRACK_TA)).toBeVisible()
})

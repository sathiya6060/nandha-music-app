// E2E — guest flows (no sign-in) against the deterministic mock
// backend (e2e/mock-backend.js). No skips: the error-state tests
// inject a backend failure (route abort in a fresh context) instead
// of relying on an unconfigured CI build.
import { test, expect } from './gate.js'
import { TRACK_TA, LOAD_ERROR, LOAD_FAILED, detectMode, dismissCookies } from './mode.js'

test.beforeEach(async ({ page }) => {
  await detectMode(page)
  await dismissCookies(page)
})

test('home loads with the real track', async ({ page }) => {
  // Track cards show the Tamil title; the English title is only on the
  // Song-of-the-Day card, whose pick changes daily — do not assert it.
  // Long timeout: the Home feed fetches the backend first, which is
  // slow behind the dev egress proxy.
  await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 30000 })
})

// Fresh context with every backend call aborted: the honest error
// state must show (never demo data, PR #18), with retry and no
// skeletons left behind.
async function withBackendDown(browser, path, run) {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const down = await context.newPage()
  await down.route('https://e2e.supabase.co/**', (route) => route.abort())
  try {
    await down.goto(path)
    await dismissCookies(down)
    await run(down)
  } finally {
    await context.close()
  }
}

test('home shows an honest error state when the backend is down', async ({ browser }) => {
  await withBackendDown(browser, '/', async (down) => {
    await expect(down.getByText(LOAD_ERROR).first()).toBeVisible({ timeout: 30000 })
    await expect(down.getByText(TRACK_TA)).toHaveCount(0)
    await expect(down.getByRole('button', { name: 'Try again' }).first()).toBeVisible()
    await expect(down.locator('.loading-skeleton')).toHaveCount(0)
  })
})

test('track page shows an honest error with retry when the backend is down', async ({ browser }) => {
  await withBackendDown(browser, '/track/vaazhvinil-orumurayenum', async (down) => {
    await expect(down.getByText(LOAD_FAILED).first()).toBeVisible({ timeout: 30000 })
    await expect(down.getByRole('button', { name: 'Try again' })).toBeVisible()
    await expect(down.getByText(TRACK_TA)).toHaveCount(0)
    await expect(down.locator('.loading-skeleton')).toHaveCount(0)
  })
})

test('search finds the track', async ({ page }) => {
  await page.goto('/search')
  // Two search inputs exist (header + main) — use the main one.
  await page.locator('#main input[type="search"]').fill('Vaazhvinil')
  // /search runs its own UNGUARDED tracks query (different React Query
  // key from Home's Redis-guarded one), so it fetches cold and needs
  // the long timeout behind the dev egress proxy.
  await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 30000 })
})

test('track page renders', async ({ page }) => {
  await page.goto('/track/vaazhvinil-orumurayenum')
  // fetchTrack is unguarded (no Redis path) and runs several
  // sequential REST calls — cold behind the dev egress proxy it can
  // take well over Playwright's 5s default.
  await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 30000 })
})

test('clicking a track title opens the track page (no false not-found)', async ({ page }) => {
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
  // The track card play button carries the Tamil title in its label.
  // The feed can take ~30s behind the dev egress proxy — wait for it.
  await expect(page.getByRole('button', { name: TRACK_TA }).first()).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: TRACK_TA }).first().click()
  const bar = page.locator('.player-bar')
  await expect(bar).toBeVisible()
  await expect(bar.getByText(TRACK_TA)).toBeVisible()
})

test('guest play uses only a signed private preview and never a full-song mint', async ({ page }) => {
  const mintActions = []
  const previewCalls = []
  const fullCalls = []
  const publicPreviewCalls = []
  page.on('request', (request) => {
    const url = request.url()
    if (url.includes('/functions/v1/get-audio-url')) {
      try { mintActions.push(request.postDataJSON()?.action || 'full') } catch { mintActions.push('unknown') }
    }
    if (url.includes('nandha-music-audio.t3.tigrisfiles.io/previews/')) previewCalls.push(url)
    if (url.includes('nandha-music-audio.t3.tigrisfiles.io/audio/')) fullCalls.push(url)
    if (url.includes('/storage/v1/object/public/previews/')) publicPreviewCalls.push(url)
  })
  // Reload so the fast-play prefetch mint is captured too (beforeEach
  // already loaded Home, warming the cache before this listener).
  await page.reload()
  await expect(page.getByRole('button', { name: TRACK_TA }).first()).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: TRACK_TA }).first().click()
  const bar = page.locator('.player-bar')
  await expect(bar).toBeVisible()
  await expect(bar.getByText(TRACK_TA)).toBeVisible()
  await expect.poll(() => previewCalls.length, { timeout: 30000 }).toBeGreaterThan(0)
  await page.waitForTimeout(8000)
  expect(mintActions.length).toBeGreaterThan(0)
  expect(mintActions.every((action) => action === 'preview')).toBe(true)
  expect(fullCalls).toHaveLength(0)
  expect(publicPreviewCalls).toHaveLength(0)
  await expect(page.getByText(/Preview ended/i).first()).toBeVisible({ timeout: 10000 })
  await expect(bar.getByText(TRACK_TA)).toBeVisible()
})

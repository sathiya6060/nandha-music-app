// E2E — no demo data anywhere, no stuck skeletons (PR #18, 28 Nov 2026).
//
// User order 28 Nov 2026: "Demo data yanga iruka kudathu full
// database la iruka data tha kamikanum flash issue iruka kudathu" —
// no demo data anywhere, only real DB data, no flash anywhere.
// Plus the stuck-skeletons report the same day: on a stalled network
// every page showed skeletons forever (Supabase fetches had no
// timeout). These checks run in both environments (see e2e/mode.js):
// backend mode asserts real tracks; unconfigured mode (CI, no env)
// asserts the honest error state — never demo data, never an
// endless skeleton screen.
import { test, expect } from '@playwright/test'
import {
  TRACK_TA,
  LOAD_ERROR,
  LOAD_FAILED,
  detectMode,
  dismissCookies,
  expectNoDemoWords,
} from './mode.js'

const PAGES = [
  '/',
  '/discover',
  '/search',
  '/library',
  '/liked',
  '/playlists',
  '/track/vaazhvinil-orumurayenum',
  '/epk',
]

// Shared hung-DB setup for the two tests below: a fresh SW-blocked page
// whose data hosts never answer — the stalled mobile network, in
// miniature. The service worker serves API calls from its own context,
// where page.route cannot hang them, so it stays blocked here too.
// `hangUpstash` also hangs the Redis cache host, so nothing at all can
// serve the page (Home's feed is Redis-guarded; the track page has no
// Redis path, but hanging it keeps the two tests' setup identical).
async function withHungPage(browser, { url, hangUpstash }, run) {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const hung = await context.newPage()
  await hung.route('**/rest/v1/*', () => {})
  await hung.route('**/auth/v1/*', () => {})
  if (hangUpstash) await hung.route('**/easy-mallard-223080.upstash.io/**', () => {})
  try {
    await hung.goto(url)
    await dismissCookies(hung)
    await run(hung)
  } finally {
    await context.close()
  }
}

// Shared hung-DB settle assertions: no page may be left on skeletons
// once it has settled, and no demo wording may appear.
async function expectHungSettled(hung, where) {
  await expect(hung.locator('.loading-skeleton')).toHaveCount(0)
  await expectNoDemoWords(hung, where)
}

test('no demo/fallback wording on any main page', async ({ page }) => {
  for (const url of PAGES) {
    await page.goto(url)
    await dismissCookies(page)
    // Let the page settle — either real content or the honest error.
    await page.locator('#main').waitFor({ state: 'visible', timeout: 15000 })
    await page.waitForTimeout(1000)
    await expectNoDemoWords(page, url)
  }
})

test('no track content while the catalog loads', async ({ browser, page }) => {
  const mode = await detectMode(page)
  // The service worker serves API calls from its own context, where
  // page.route cannot delay them — block it for this test so the
  // delay below actually stalls the catalog fetch.
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const delayed = await context.newPage()
  // Delay BOTH data paths: Supabase REST and the Redis cache host.
  // Home's feed is Redis-guarded — with a warm cache it would paint
  // tracks at once and the mid-load check below would fail.
  await delayed.route('**/rest/v1/*', async (route) => {
    await new Promise((r) => setTimeout(r, 2500))
    await route.continue()
  })
  await delayed.route('**/easy-mallard-223080.upstash.io/**', async (route) => {
    await new Promise((r) => setTimeout(r, 2500))
    await route.continue()
  })
  try {
    await delayed.goto('/')
    await dismissCookies(delayed)
    if (mode === 'backend') {
      // Mid-load (~1s in, catalog still delayed): skeletons only, zero
      // track titles — the old static fallback used to paint Vaazhvinil
      // here instantly.
      await delayed.waitForTimeout(1000)
      await expect(delayed.getByText(TRACK_TA)).toHaveCount(0)
      await expect(delayed.locator('.loading-skeleton').first()).toBeVisible()
      // Settled: real tracks.
      await expect(delayed.getByText(TRACK_TA).first()).toBeVisible({ timeout: 15000 })
    } else {
      // Unconfigured: the client is null, so the catalog fails at once
      // — there is no skeleton phase at all; the honest error shows.
      await expect(delayed.getByText(LOAD_ERROR).first()).toBeVisible({ timeout: 15000 })
      await expect(delayed.getByText(TRACK_TA)).toHaveCount(0)
    }
    await expectNoDemoWords(delayed, '/ (after delayed load)')
  } finally {
    await context.close()
  }
})

test('DB unreachable shows an honest error, never the fallback track', async ({ browser, page }) => {
  await detectMode(page)
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const unreachable = await context.newPage()
  // Abort BOTH data paths: Supabase REST and the Redis cache host.
  // Without the Upstash abort, a warm cache would serve real tracks
  // in the guarded Home feed while the unguarded sections error —
  // the count(0) assertion below would fail on real cached data.
  await unreachable.route('**/rest/v1/*', (route) => route.abort())
  await unreachable.route('**/auth/v1/*', (route) => route.abort())
  await unreachable.route('**/easy-mallard-223080.upstash.io/**', (route) => route.abort())
  try {
    await unreachable.goto('/')
    await dismissCookies(unreachable)
    await expect(unreachable.getByText(LOAD_ERROR).first()).toBeVisible({ timeout: 30000 })
    await expect(unreachable.getByText(TRACK_TA)).toHaveCount(0)
    await expectNoDemoWords(unreachable, '/ (DB unreachable)')
  } finally {
    await context.close()
  }
})

test('hung DB shows an error within a bounded time, never endless skeletons', async ({ browser, page }) => {
  await detectMode(page)
  await withHungPage(browser, { url: '/', hangUpstash: false }, async (hung) => {
    // Home's feed is Redis-guarded: with Supabase hung, a WARM cache
    // still serves real tracks (by design — cached/progressive
    // content, not a bug); with a cold cache the honest error shows.
    // Either way the page must settle within a bounded time — never
    // skeletons forever (harness repro: 40s+, skeletons forever).
    await hung.waitForFunction(
      () =>
        document.body.innerText.includes('வாழ்வினில் ஒருமுறையேனும்') ||
        /couldn.t load the music/i.test(document.body.innerText),
      { timeout: 35000 },
    )
    await expectHungSettled(hung, '/ (DB hung)')
  })
})

test('hung DB on a track page shows an honest error, never endless skeletons', async ({ browser, page }) => {
  await detectMode(page)
  await withHungPage(browser, { url: '/track/vaazhvinil-orumurayenum', hangUpstash: true }, async (hung) => {
    // 10s fetch timeout + 1 React Query retry (+~1s backoff) + 10s
    // timeout ≈ 21–24s. Before the fix this never resolved at all.
    await expect(hung.getByText(LOAD_FAILED).first()).toBeVisible({ timeout: 35000 })
    await expect(hung.getByText(TRACK_TA)).toHaveCount(0)
    await expectHungSettled(hung, '/track (DB hung)')
  })
})

test('every main page shows real content within a bounded time', async ({ page }) => {
  const mode = await detectMode(page)
  const checks = [
    ['/', 'home track'],
    ['/search', 'search heading'],
    ['/library', 'library heading'],
    ['/track/vaazhvinil-orumurayenum', 'track title'],
    ['/discover', 'discover heading'],
  ]
  for (const [url, label] of checks) {
    await page.goto(url)
    await dismissCookies(page)
    if (mode === 'unconfigured' && url === '/') {
      await expect(page.getByText(LOAD_ERROR).first()).toBeVisible({ timeout: 15000 })
    } else if (mode === 'unconfigured' && url.startsWith('/track/')) {
      await expect(page.getByText(LOAD_FAILED).first()).toBeVisible({ timeout: 15000 })
    } else if (url === '/') {
      await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 15000 })
    } else if (url === '/search') {
      await expect(page.getByRole('heading', { name: 'Search' })).toBeVisible({ timeout: 15000 })
    } else if (url === '/library') {
      await expect(page.getByRole('heading', { name: 'Your Library' })).toBeVisible({ timeout: 15000 })
    } else if (url === '/discover') {
      await expect(page.getByRole('heading', { name: 'Discover' })).toBeVisible({ timeout: 15000 })
    } else {
      await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 15000 })
    }
    // And no page may be left on skeletons once it has settled.
    await expect(page.locator('.loading-skeleton')).toHaveCount(0)
    await expectNoDemoWords(page, `${url} (${label})`)
  }
})

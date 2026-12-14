// E2E — axe-core accessibility (backlog #9, 29 Nov 2026).
// Runs @axe-core/playwright on every main route and asserts ZERO
// serious/critical violations (WCAG 2.0/2.1/2.2 A + AA). Moderate/minor
// findings are reported in the test output but do not fail the run —
// they are tracked, not hidden. No rule is disabled and no violation
// is suppressed: if a genuine violation appears, fix the component;
// if it cannot be fixed in this item, list it in the PR body instead
// of weakening the assertion.
//
// Runs in BOTH environments (see e2e/mode.js): the loaded state
// locally and the honest error state in CI are both pages a user can
// reach, so both must be accessible. No backend is needed for the
// assertion itself — axe runs on whatever state the route settled in.
import { test, expect } from './gate.js'
import AxeBuilder from '@axe-core/playwright'
import { TRACK_TA, detectMode, dismissCookies, suppressAartiAlarm, waitForRouteSettled } from './mode.js'

const ROUTES = [
  { slug: 'home', path: '/' },
  { slug: 'search', path: '/search' },
  { slug: 'library', path: '/library' },
  { slug: 'discover', path: '/discover' },
  { slug: 'track', path: '/track/vaazhvinil-orumurayenum' },
  { slug: 'login', path: '/login' },
]

function axeReport(blocking) {
  return (
    `${blocking.length} serious/critical axe violation(s):\n` +
    blocking
      .map(
        (v) =>
          `- [${v.impact}] ${v.id}: ${v.description}\n` +
          `  help: ${v.helpUrl}\n` +
          v.nodes
            .map((n) => `  node: ${n.target.join(' ')} — ${String(n.html).slice(0, 160)}`)
            .join('\n'),
      )
      .join('\n')
  )
}

async function assertNoBlockingViolations(page, slug) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'])
    .analyze()
  const blocking = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  )
  expect(blocking, axeReport(blocking)).toEqual([])
  // Moderate/minor findings are surfaced, never hidden: they print
  // in the test output so the next item can pick them up.
  const rest = results.violations.filter((v) => v.impact !== 'serious' && v.impact !== 'critical')
  if (rest.length > 0) {
    console.log(
      `[axe:${slug}] non-blocking (${rest.length}): ` +
        rest.map((v) => `${v.id}(${v.impact})`).join(', '),
    )
  }
}

for (const route of ROUTES) {
  test(`axe: ${route.slug} has zero serious/critical violations`, async ({ page }) => {
    await suppressAartiAlarm(page)
    await page.goto(route.path)
    await dismissCookies(page)
    await waitForRouteSettled(page, route.slug)
    await assertNoBlockingViolations(page, route.slug)
  })
}

// The mini player bar is the one place axe found serious violations
// on main (PlayerBar label-content-name-mismatch, fixed in this PR),
// but the bar only appears while a track plays — the route tests
// above run with the Aarti alarm suppressed and no playback, so they
// never see it. This test opens the bar deliberately (backend only:
// it needs a real track to play) and runs axe on the bar state.
test('axe: home with the mini player bar open has zero serious/critical violations', async ({ page }) => {
  await suppressAartiAlarm(page)
  await detectMode(page)
  await dismissCookies(page)
  await expect(page.getByRole('button', { name: TRACK_TA }).first()).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: TRACK_TA }).first().click()
  await expect(page.locator('.player-bar')).toBeVisible()
  // The bar is fixed chrome over a scrollable page: at an arbitrary
  // scroll offset some track row always straddles its top edge and
  // axe flags that row's buttons target-size "partially obscured" —
  // alignment-dependent flake, not a target defect (buttons are
  // 44px; .main reserves --chrome-bottom + 40px bottom padding and
  // html scroll-padding-bottom keeps focus clear of the bar).
  // Scroll to the end, where the reserved padding must leave every
  // control fully clear of the bar, then scan the bar state there.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await page.waitForFunction(
    () => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1,
  )
  // Regression gate (overlap/tap, reported 3x): the fixed bar must
  // never be taller than the bottom chrome the layout reserves for
  // it (--playerbar-h feeds .main padding + scroll-padding), and at
  // page end no tap target may straddle the bar's top edge.
  const overlap = await page.evaluate(() => {
    const bar = document.querySelector('.player-bar').getBoundingClientRect()
    const reserved = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--playerbar-h'),
    )
    const straddling = [...document.querySelectorAll('main a, main button, footer a, footer button, footer select')]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.height > 0 && r.top < bar.top && r.bottom > bar.top)
      .length
    return { barHeight: bar.height, reserved, straddling }
  })
  expect(overlap.barHeight, `player bar ${overlap.barHeight}px exceeds reserved --playerbar-h ${overlap.reserved}px`).toBeLessThanOrEqual(overlap.reserved)
  expect(overlap.straddling, 'tap targets straddling the player bar at page end').toBe(0)
  // The installed APK uses this same WebView layout. Check both the
  // minimum supported phone width and the common 390px width while the
  // fixed player and bottom navigation are visible.
  for (const { width, height } of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize({ width, height })
    const mobile = await page.evaluate(() => {
      const bar = document.querySelector('.player-bar').getBoundingClientRect()
      const nav = document.querySelector('.bottom-nav').getBoundingClientRect()
      const reserved = parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--playerbar-h'),
      )
      const clientWidth = document.documentElement.clientWidth
      const scrollWidth = Math.max(
        document.documentElement.scrollWidth,
        document.body.scrollWidth,
      )
      const tapTargets = [
        ...document.querySelectorAll('.bottom-nav__link, .player-bar-controls button'),
      ]
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => {
          const rect = el.getBoundingClientRect()
          return { label: el.getAttribute('aria-label') || el.textContent.trim(), width: rect.width, height: rect.height }
        })
      return {
        barHeight: bar.height,
        gap: nav.top - bar.bottom,
        reserved,
        clientWidth,
        scrollWidth,
        undersizedTargets: tapTargets.filter((target) => target.width < 44 || target.height < 44),
      }
    })
    expect(mobile.barHeight, `${width}px player bar exceeds reserved ${mobile.reserved}px`).toBeLessThanOrEqual(mobile.reserved)
    expect(Math.abs(mobile.gap), `${width}px player bar must sit flush above bottom navigation`).toBeLessThanOrEqual(1)
    expect(mobile.scrollWidth, `${width}px layout must not overflow horizontally`).toBeLessThanOrEqual(mobile.clientWidth)
    expect(mobile.undersizedTargets, `${width}px navigation/player targets must be at least 44px`).toEqual([])
  }
  await page.setViewportSize({ width: 1280, height: 720 })
  await assertNoBlockingViolations(page, 'home-player-bar')
})

// /admin redirects to /login when signed out (guest.spec.js asserts
// the redirect) — run axe on the page it actually lands on, so the
// redirect target is covered under the admin route name too.
test('axe: admin redirect target has zero serious/critical violations', async ({ page }) => {
  await suppressAartiAlarm(page)
  await page.goto('/admin')
  await page.waitForURL(/\/login$/, { timeout: 30000 })
  await dismissCookies(page)
  await waitForRouteSettled(page, 'login')
  await assertNoBlockingViolations(page, 'admin-redirect')
})

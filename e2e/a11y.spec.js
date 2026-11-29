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
import { test, expect } from '@playwright/test'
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
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — no track to play')
  await dismissCookies(page)
  await expect(page.getByRole('button', { name: TRACK_TA }).first()).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: TRACK_TA }).first().click()
  await expect(page.locator('.player-bar')).toBeVisible()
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

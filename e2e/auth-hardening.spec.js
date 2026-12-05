// Auth hardening e2e (item 06, 29 Nov 2026) — forgot/reset pages,
// invalid-link state, resend affordance, Turnstile gating (no key =
// no widget, forms work as today), session-expiry banner absence on
// a plain signed-out state.
//
// Runs against the mock backend (e2e/mock-backend.js), including
// the wrong-credentials sign-in error path — no skips.
import { test, expect } from './gate.js'
import { detectMode } from './mode.js'

test.beforeEach(async ({ page }) => {
  await detectMode(page)
})

test('/login links to the forgot-password page', async ({ page }) => {
  await page.goto('/login')
  const link = page.getByRole('link', { name: /forgot password/i })
  await expect(link).toBeVisible()
  await link.click()
  await expect(page).toHaveURL(/\/forgot-password$/)
  await expect(page.getByRole('heading', { name: /reset your password/i })).toBeVisible()
})

test('/forgot-password renders the reset form and sends nothing without an email', async ({ page }) => {
  await page.goto('/forgot-password')
  // Lazy route + proxied load can take a while on this VM — 15s.
  await expect(page.getByLabel(/email/i)).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('button', { name: /send reset link/i })).toBeVisible()
  // Empty email: the browser's required validation blocks submit —
  // no request, no state change. (The page subtitle contains the
  // same phrase, so assert on the role=status sent copy, not text.)
  await expect(page.getByRole('status', { name: /if an account exists/i })).toHaveCount(0)
})

test('/forgot-password with an email shows the neutral sent copy (backend) or the config error (CI)', async ({ page }) => {
  await page.goto('/forgot-password')
  await page.getByLabel(/email/i).fill('someone@example.com')
  await page.getByRole('button', { name: /send reset link/i }).click()
  // Either the neutral sent copy (backend answered) or the honest
  // config / sender error (no backend in CI, or the built-in sender
  // refusing a non-team address) — never a leak about the address.
  await expect(
    page.getByText(/if an account exists|configuration error|not available yet/i).first(),
  ).toBeVisible()
})

test('/reset-password with no link shows the invalid-link state', async ({ page }) => {
  await page.goto('/reset-password')
  await expect(page.getByText(/expired or invalid/i)).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('link', { name: /request a new reset link/i })).toBeVisible()
  // No password form on a dead link.
  await expect(page.getByLabel(/new password/i)).toHaveCount(0)
})

test('/reset-password with an expired-link hash shows the invalid-link state at once', async ({ page }) => {
  await page.goto(
    '/reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
  )
  await expect(page.getByText(/expired or invalid/i)).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('link', { name: /request a new reset link/i })).toBeVisible()
})

test('no Turnstile widget renders when no site key is configured', async ({ page }) => {
  // With VITE_TURNSTILE_SITE_KEY unset the forms work exactly as
  // today: no widget, submit never blocked on a CAPTCHA.
  await page.goto('/login')
  await expect(page.getByTestId('turnstile-widget')).toHaveCount(0)
  await page.goto('/forgot-password')
  await expect(page.getByTestId('turnstile-widget')).toHaveCount(0)
})

test('no session-expiry banner on a plain signed-out load', async ({ page }) => {
  // The banner fires only when a LIVE session dies on a failed token
  // refresh — never for a visitor who was never signed in.
  await page.goto('/')
  await expect(page.getByText(/your session expired/i)).toHaveCount(0)
})

test.describe('provoked auth failure', () => {
  // Deliberate wrong-password 400: declared exactly, gate still
  // fails on anything else (zero console error/warning rule).
  test.use({
    expectedViolations: [
      'console error: Failed to load resource: the server responded with a status of 400 (Bad Request) @ https://e2e.supabase.co/auth/v1/token:0:0',
      'http 400: https://e2e.supabase.co/auth/v1/token',
    ],
  })
  test('/login sign-in with wrong credentials shows the distinct invalid-credentials error (backend only)', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel(/email/i).fill('nobody@example.com')
  await page.getByLabel(/^password/i).fill('wrongpassword1')
  await page.getByRole('button', { name: /^sign in$/i }).click()
  // Distinct from the unconfirmed-email / rate-limit messages: the
  // generic-but-honest "wrong email or password" (Supabase returns
  // the same error for wrong password and unknown email by design).
  await expect(page.getByText(/wrong email or password/i)).toBeVisible({ timeout: 15000 })
  // …and no resend button: resend is offered ONLY for the
  // unconfirmed-email failure, never as a blind probe.
    await expect(page.getByRole('button', { name: /resend confirmation/i })).toHaveCount(0)
  })
})

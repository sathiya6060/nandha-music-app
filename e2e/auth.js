// Shared auth helpers for the listener/admin Playwright projects
// (backlog item #8, 29 Nov 2026).
//
// Credentials come ONLY from environment variables — never hardcoded,
// never committed. They are GitHub repo secrets in CI (see
// docs/staging.md §5): E2E_LISTENER_EMAIL / E2E_LISTENER_PASSWORD and
// E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD. When a pair is absent the
// specs skip cleanly, so CI stays green until the secrets exist.
import { expect } from '@playwright/test'

export function listenerCreds() {
  const email = process.env.E2E_LISTENER_EMAIL
  const password = process.env.E2E_LISTENER_PASSWORD
  return email && password ? { email, password } : null
}

export function adminCreds() {
  const email = process.env.E2E_ADMIN_EMAIL
  const password = process.env.E2E_ADMIN_PASSWORD
  return email && password ? { email, password } : null
}

/**
 * Sign in through the real /login form. Success = the app navigates
 * away from /login (listener -> /, admin -> /admin). A failed sign-in
 * stays on /login with an error, so the URL assertion fails loudly
 * instead of letting later steps run signed out.
 */
export async function signIn(page, { email, password }) {
  await page.goto('/login')
  await page.locator('#login-email').fill(email)
  await page.locator('#login-password').fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15000 })
}

/** The signed-in account menu button (TopBar avatar menu). */
export function accountMenuButton(page) {
  return page.getByRole('button', { name: /^Account:/ })
}

/** Assert the given email is the signed-in user (via the TopBar menu). */
export async function expectSignedInAs(page, email) {
  // The avatar button's text is just the user's initial — the email
  // lives in its aria-label ("Account: <email>").
  const menu = accountMenuButton(page)
  await expect(menu).toBeVisible({ timeout: 15000 })
  await expect(menu).toHaveAttribute('aria-label', `Account: ${email}`)
}

/** Sign out through the TopBar account menu. */
export async function signOut(page) {
  await accountMenuButton(page).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(accountMenuButton(page)).toHaveCount(0, { timeout: 15000 })
}

/**
 * Delete the signed-in account through the delete-account Edge
 * Function, called directly (page.request is not CORS-bound) with the
 * session token from localStorage. Used ONLY as cleanup when the
 * in-app delete is blocked by the function's CORS allowlist (preview
 * origins are not allowlisted — see docs/staging.md §5): the token is
 * the user's own session token, the URL is derived from that same
 * session (never hardcoded), and the call deletes only the caller.
 * Returns true when the function answered { ok: true }.
 */
export async function deleteAccountViaApi(page) {
  const entry = await page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      const m = key && key.match(/^sb-(.+)-auth-token$/)
      if (m) return { ref: m[1], raw: localStorage.getItem(key) }
    }
    return null
  })
  if (!entry) return false
  let token = null
  try {
    token = JSON.parse(entry.raw)?.access_token
  } catch {
    token = null
  }
  if (!token) return false
  const res = await page.request.post(
    `https://${entry.ref}.supabase.co/functions/v1/delete-account`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      data: {},
    },
  )
  if (!res.ok()) return false
  const body = await res.json().catch(() => null)
  return body?.ok === true
}

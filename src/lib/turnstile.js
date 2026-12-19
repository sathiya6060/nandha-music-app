// Cloudflare Turnstile (CAPTCHA) helpers — item 06, 29 Nov 2026.
//
// The widget is gated on VITE_TURNSTILE_SITE_KEY (config.turnstileSiteKey).
// With no key configured the auth forms work exactly as today: no
// widget renders, submit is never blocked. With a key, the widget must
// produce a token before the form submits, and the token is passed to
// Supabase as `captchaToken` — Supabase verifies it server-side with
// the secret key (dashboard only, never in this repo). The widget
// alone is NOT the protection: without the dashboard toggle, a bot
// can call the Auth API directly and skip the form entirely.
// See docs/auth.md.
//
// No new dependency: the plain Turnstile script is loaded on demand
// by TurnstileWidget.jsx (the @marsidev/react-turnstile wrapper does
// the same thing under the hood).

/** Turnstile script URL (Cloudflare-hosted). */
export const TURNSTILE_SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js'

/**
 * True when the form must wait for a Turnstile token: a site key is
 * configured and no token has been produced yet. Pure — unit-tested.
 * (When no key is configured this is always false: the forms work
 * exactly as before, with no breakage.)
 */
export function turnstileRequired(siteKey, token) {
  return Boolean(siteKey && String(siteKey).trim() !== '' && !token)
}

/**
 * Effective site key for the auth forms given the admin toggle
 * (Site Settings -> turnstileEnabled, default ON). OFF hides the
 * widget and no captchaToken is sent. NOTE: this is the app side
 * only — Supabase Auth CAPTCHA enforcement (dashboard -> Auth ->
 * Attack Protection) is a separate switch; a full disable needs
 * BOTH off, otherwise Supabase rejects token-less sign-ins.
 * Pure — unit-tested.
 */
export function effectiveTurnstileSiteKey(siteKey, enabled) {
  return enabled === undefined || enabled === 0 || enabled === false ? '' : siteKey
}

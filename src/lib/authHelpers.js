// Auth helpers — pure functions shared by auth.jsx (provider),
// Login.jsx (error mapping) and tests. Kept in their own module
// because react(only-export-components) flags non-component exports
// from auth.jsx, and these helpers are used (and unit-tested)
// outside the provider.
//
// Admin authority (contract with migration 005 + 007, Area C-ADMIN):
// the client calls supabase.rpc('is_admin') and supabase.rpc('is_artist')
// ONCE per session (018/C-M3) and uses their results as the role source
// of truth — the DB user_roles row decides, not the email. If an RPC
// errors (e.g. migration 005/018 not applied yet), the ADMIN_EMAILS
// allowlist is the fallback FOR UI ROUTING ONLY (a console warning is
// logged), because RLS still enforces every write server-side. Blocked
// users (migration 007: profiles.blocked, via the is_blocked() RPC)
// cannot sign in and cannot restore a session.

/** The ONLY account that may access /admin. Case-insensitive. */
export const ADMIN_EMAILS = ['officialnandhamusic@gmail.com']

function isAdminEmail(email) {
  return ADMIN_EMAILS.includes(String(email || '').trim().toLowerCase())
}

/** Email-allowlist role (fallback only — see the header contract). */
export function roleFromSupabaseUser(sbUser) {
  if (!sbUser) return 'listener'
  if (isAdminEmail(sbUser.email)) return 'admin'
  // L1: app_metadata only. user_metadata is user-writable, so it must
  // never decide a role.
  const metaRole = sbUser.app_metadata?.role
  return metaRole === 'artist' ? 'artist' : 'listener'
}

/**
 * Effective role from the session user + the is_admin() / is_artist()
 * RPC results.
 * - adminRpc === true  → 'admin' (DB user_roles is the source of truth)
 * - artistRpc === true → 'artist' (DB user_roles; app_metadata is never
 *   set anywhere, so the DB is the only real artist source — 018/C-M3)
 * - both RPCs false    → 'listener' (the DB answered; stale app_metadata
 *   does not override it)
 * - artistRpc === false, adminRpc pending → 'admin' only for the
 *   allowlist email, else 'listener'
 * - either RPC null    → RPC pending or failed; allowlist fallback for
 *   UI routing only (writes are still enforced by RLS). Until 018 is
 *   applied is_artist() is ungranted (42501 → null), so artists keep
 *   resolving via app_metadata exactly as before.
 */
export function resolveRole(sbUser, adminRpc, artistRpc) {
  if (adminRpc === true) return 'admin'
  if (artistRpc === true) return 'artist'
  if (adminRpc === false && artistRpc === false) return 'listener'
  if (artistRpc === false) return roleFromSupabaseUser(sbUser) === 'admin' ? 'admin' : 'listener'
  return roleFromSupabaseUser(sbUser)
}

/**
 * Stable error kind for a Supabase Auth failure. Login / reset pages
 * branch on this (e.g. only 'email-not-confirmed' shows the resend
 * button); mapAuthError below turns the kind into a locale key.
 *
 * Distinctness — and its deliberate limit (item 06, 29 Nov 2026):
 * Supabase returns the SAME error ("Invalid login credentials") for a
 * wrong password AND for an unknown email, by design: distinguishing
 * them would let anyone probe which emails have accounts (user
 * enumeration). So 'invalid-credentials' covers both and the sign-in
 * copy says "wrong email or password" without naming which half.
 * Everything Supabase DOES distinguish gets its own kind + message:
 * unconfirmed email, rate limits (per-IP sign-in limit vs the
 * per-project email-send limit), already-registered, weak password,
 * expired/invalid recovery link, missing/failed CAPTCHA, blocked,
 * config. See docs/auth.md for the full tradeoff note.
 */
export function authErrorKind(error, mode = 'signin') {
  if (!error) return null
  const message = String(error.message || error || '').toLowerCase()
  const status = Number(error.status || 0)
  if (message === 'account_blocked' || message.includes('account blocked')) return 'account-blocked'
  if (message === 'config_error') return 'config-error'
  // Built-in sender only delivers to team addresses: resets are
  // unavailable for public addresses until custom SMTP is configured
  // (a morning step — see docs/auth.md). Not a rate limit, and not
  // the user's fault — its own message.
  if (/email_address_not_authorized/i.test(message)) return 'email-not-authorized'
  // Email-send limit (over_email_send_rate_limit): the whole project
  // has used its hourly email allowance (2/hour on the built-in
  // sender). Different cause — and different fix — from the per-IP
  // sign-in limit below, so it gets its own message.
  if (/over_email_send_rate_limit|email rate limit exceeded/i.test(message)) {
    return 'email-rate-limited'
  }
  if (status === 429 || /too many requests|rate limit|rate_limit|over_request_limit/i.test(message)) {
    return 'rate-limited'
  }
  if (/email not confirmed|email_not_confirmed|confirmation/i.test(message)) return 'email-not-confirmed'
  // Recovery link expired / already used / malformed (otp_expired,
  // "Token has expired or is invalid"). The reset page also parses
  // the URL hash directly — see parseRecoveryHash.
  if (/otp_expired|token has expired|expired.*token|invalid.*token|token.*invalid|link.*expired|expired.*link/i.test(message)) {
    return 'expired-link'
  }
  // CAPTCHA enforced server-side but the token was missing/invalid.
  if (/captcha/i.test(message)) return 'captcha-failed'
  if (mode === 'signup') {
    if (/user already registered|already registered|already exists|user_already_exists/i.test(message)) {
      return 'already-registered'
    }
    if (/weak password|password.*too (short|weak)|at least 6 characters/i.test(message)) {
      return 'weak-password'
    }
    return 'signup-error'
  }
  if (/invalid login credentials|invalid credentials|invalid email or password/i.test(message)) {
    return 'invalid-credentials'
  }
  return 'signin-error'
}

const AUTH_KIND_TO_KEY = {
  'account-blocked': 'auth.accountBlocked',
  'config-error': 'auth.configError',
  'email-rate-limited': 'auth.emailRateLimited',
  'email-not-authorized': 'auth.emailNotAuthorized',
  'rate-limited': 'auth.rateLimited',
  'email-not-confirmed': 'auth.emailNotConfirmed',
  'expired-link': 'auth.resetLinkInvalid',
  'captcha-failed': 'auth.captchaFailed',
  'already-registered': 'auth.emailAlreadyRegistered',
  'weak-password': 'auth.weakPassword',
  'signup-error': 'auth.signUpError',
  'invalid-credentials': 'auth.invalidCredentials',
  'signin-error': 'auth.signInError',
}

/**
 * Map a Supabase Auth error to a locale key (Login renders t(key)).
 * Sign-up and sign-in failures get distinct messages: "already
 * registered" must never read as a sign-in error. Returns null when
 * there is no error. Exported for tests.
 */
export function mapAuthError(error, mode = 'signin') {
  const kind = authErrorKind(error, mode)
  return kind ? AUTH_KIND_TO_KEY[kind] : null
}

/**
 * Parse a Supabase recovery-link URL hash (#access_token=…&type=recovery
 * on success; #error=access_denied&error_code=otp_expired… when the
 * link expired or was already used). Returns null when the hash
 * carries no auth error, so the reset page can tell "no link at all"
 * from "link present but dead". Pure — unit-tested.
 */
export function parseRecoveryHash(hash) {
  const raw = String(hash || '').replace(/^#/, '')
  if (!raw) return null
  const params = new URLSearchParams(raw)
  const error = params.get('error')
  if (!error) return null
  return {
    error,
    errorCode: params.get('error_code') || '',
    errorDescription: params.get('error_description') || '',
  }
}

/**
 * Validate the reset-password form. Returns a locale key for the
 * first problem, or null when the new password is acceptable.
 * Pure — unit-tested.
 */
export function validateNewPassword(password, confirm) {
  if (!password || password.length < 6) return 'auth.passwordTooShort'
  if (password !== confirm) return 'auth.passwordMismatch'
  return null
}

/**
 * True when the user is blocked (migration 007: profiles.blocked,
 * read via the is_blocked() RPC). Falls back to a direct profiles
 * select when the RPC is not deployed yet; any failure means "not
 * blocked" — a blocked flag cannot exist before 007 is applied.
 * Exported for tests; `client` is the supabase client (or a fake).
 */
export async function checkBlockedStatus(client, userId) {
  if (!client || !userId) return false
  try {
    const { data, error } = await client.rpc('is_blocked')
    if (!error && typeof data === 'boolean') return data
  } catch {
    // RPC missing (007 not applied yet) — try the profiles read.
  }
  try {
    const { data, error } = await client
      .from('profiles')
      .select('blocked')
      .eq('id', userId)
      .maybeSingle()
    if (!error && data) return data.blocked === true
  } catch {
    // No profiles row / no blocked column — not blocked.
  }
  return false
}

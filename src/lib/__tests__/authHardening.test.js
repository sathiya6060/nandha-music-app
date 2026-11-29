// Item 06 (29 Nov 2026): auth hardening — distinct error kinds,
// recovery-hash parsing, reset-password validation, Turnstile gating.
// Pure helpers only; the provider/pages are exercised in e2e.
import { describe, it, expect } from 'vitest'

import {
  authErrorKind,
  mapAuthError,
  parseRecoveryHash,
  validateNewPassword,
} from '../authHelpers.js'
import { turnstileRequired } from '../turnstile.js'

describe('authErrorKind (distinct errors, item 06)', () => {
  it('returns null when there is no error', () => {
    expect(authErrorKind(null)).toBeNull()
    expect(authErrorKind(undefined)).toBeNull()
  })

  it('wrong password and unknown email share ONE kind by design — Supabase returns the identical error for both (enumeration protection); see docs/auth.md', () => {
    expect(authErrorKind({ message: 'Invalid login credentials' }, 'signin')).toBe(
      'invalid-credentials',
    )
    expect(mapAuthError({ message: 'Invalid login credentials' }, 'signin')).toBe(
      'auth.invalidCredentials',
    )
  })

  it('unconfirmed email is distinct from wrong password', () => {
    expect(authErrorKind({ message: 'Email not confirmed' }, 'signin')).toBe(
      'email-not-confirmed',
    )
    expect(mapAuthError({ message: 'Email not confirmed' }, 'signin')).toBe(
      'auth.emailNotConfirmed',
    )
  })

  it('email-send limit is distinct from the per-IP sign-in rate limit', () => {
    expect(
      authErrorKind({ message: 'email rate limit exceeded', status: 429 }, 'signin'),
    ).toBe('email-rate-limited')
    expect(
      mapAuthError({ message: 'email rate limit exceeded', status: 429 }, 'signin'),
    ).toBe('auth.emailRateLimited')
    expect(authErrorKind({ message: 'over_email_send_rate_limit' }, 'signin')).toBe(
      'email-rate-limited',
    )
    expect(authErrorKind({ message: 'too many requests', status: 429 }, 'signin')).toBe(
      'rate-limited',
    )
    expect(mapAuthError({ message: 'too many requests', status: 429 }, 'signin')).toBe(
      'auth.rateLimited',
    )
  })

  it('built-in sender refusing a non-team address is its own kind', () => {
    expect(authErrorKind({ message: 'email_address_not_authorized' }, 'signin')).toBe(
      'email-not-authorized',
    )
    expect(mapAuthError({ message: 'email_address_not_authorized' }, 'signin')).toBe(
      'auth.emailNotAuthorized',
    )
  })

  it('expired / invalid recovery link has its own kind', () => {
    expect(authErrorKind({ message: 'Token has expired or is invalid' }, 'signin')).toBe(
      'expired-link',
    )
    expect(authErrorKind({ message: 'otp_expired' }, 'signin')).toBe('expired-link')
    expect(mapAuthError({ message: 'Token has expired or is invalid' }, 'signin')).toBe(
      'auth.resetLinkInvalid',
    )
  })

  it('missing / failed CAPTCHA has its own kind', () => {
    expect(authErrorKind({ message: 'captcha verification failed' }, 'signin')).toBe(
      'captcha-failed',
    )
    expect(mapAuthError({ message: 'captcha verification failed' }, 'signup')).toBe(
      'auth.captchaFailed',
    )
  })

  it('signup kinds stay distinct from signin kinds', () => {
    expect(authErrorKind({ message: 'User already registered' }, 'signup')).toBe(
      'already-registered',
    )
    expect(authErrorKind({ message: 'User already registered' }, 'signin')).toBe(
      'signin-error',
    )
  })

  it('sentinel messages keep their kinds', () => {
    expect(authErrorKind({ message: 'account_blocked' }, 'signin')).toBe('account-blocked')
    expect(authErrorKind({ message: 'config_error' }, 'signin')).toBe('config-error')
  })
})

describe('parseRecoveryHash (reset-page link states)', () => {
  it('returns null for an empty hash or a success hash', () => {
    expect(parseRecoveryHash('')).toBeNull()
    expect(parseRecoveryHash('#')).toBeNull()
    expect(
      parseRecoveryHash('#access_token=abc&token_type=bearer&type=recovery'),
    ).toBeNull()
  })

  it('parses an expired-link error hash', () => {
    const parsed = parseRecoveryHash(
      '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
    )
    expect(parsed.error).toBe('access_denied')
    expect(parsed.errorCode).toBe('otp_expired')
    expect(parsed.errorDescription).toMatch(/invalid or has expired/i)
  })

  it('parses an error hash without a code', () => {
    const parsed = parseRecoveryHash('#error=access_denied')
    expect(parsed.error).toBe('access_denied')
    expect(parsed.errorCode).toBe('')
  })
})

describe('validateNewPassword (reset form)', () => {
  it('rejects short passwords', () => {
    expect(validateNewPassword('abc', 'abc')).toBe('auth.passwordTooShort')
    expect(validateNewPassword('', '')).toBe('auth.passwordTooShort')
  })

  it('rejects mismatched confirmation', () => {
    expect(validateNewPassword('newpass1', 'newpass2')).toBe('auth.passwordMismatch')
  })

  it('accepts a matching password of 6+ characters', () => {
    expect(validateNewPassword('newpass1', 'newpass1')).toBeNull()
  })
})

describe('turnstileRequired (CAPTCHA gating)', () => {
  it('never blocks when no site key is configured — forms work as today', () => {
    expect(turnstileRequired('', null)).toBe(false)
    expect(turnstileRequired(undefined, null)).toBe(false)
    expect(turnstileRequired('   ', null)).toBe(false)
  })

  it('blocks submit until the widget produces a token when a key is set', () => {
    expect(turnstileRequired('0x4AAAAAAAtest', null)).toBe(true)
    expect(turnstileRequired('0x4AAAAAAAtest', '')).toBe(true)
    expect(turnstileRequired('0x4AAAAAAAtest', 'token-abc')).toBe(false)
  })
})

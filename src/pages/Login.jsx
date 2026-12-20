import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useI18n } from '../lib/i18n.js'
import { ADMIN_EMAILS, authErrorKind, mapAuthError } from '../lib/authHelpers.js'
import { config } from '../lib/config.js'
import { turnstileRequired, effectiveTurnstileSiteKey } from '../lib/turnstile.js'
import { useSiteSettings } from '../lib/adminStore.js'
import { useAuth } from '../lib/auth.jsx'
import TurnstileWidget from '../components/TurnstileWidget.jsx'
import { track, ANALYTICS_EVENTS } from '../lib/analytics.js'
import { captureEvent, logEvent } from '../lib/posthog.js'
import { setPageMeta, resetPageMeta } from '../lib/pageMeta.js'

const authLoadingStyles = {
  container: { maxWidth: 420, margin: '0 auto' },
  form: { flexDirection: 'column', alignItems: 'stretch' },
  label: { width: 88, height: 16 },
  input: { height: 44 },
  captchaSlot: { display: 'flex', flexDirection: 'column', gap: 8 },
  captcha: { width: 300, maxWidth: '100%', height: 65 },
  captchaNote: { width: 240, maxWidth: '100%', height: 36 },
  button: { width: 120, height: 44 },
  link: { width: 160, height: 18, marginTop: 12 },
  consent: { width: '100%', height: 36, marginTop: 16 },
  switch: { marginTop: 16 },
}

/**
 * Route '/login' — deliberately NOT linked anywhere in the public UI.
 * The admin opens this URL directly (or from a bookmark).
 * Email + password sign-in via Supabase, or create the account here
 * (sign-up). On success, the allowlisted admin email goes to /admin,
 * everyone else goes home. Listening needs no account at all.
 *
 * Google sign-in is HIDDEN (27 Nov 2026): the Google provider is
 * DISABLED in Supabase Auth (Email is enabled), so the button would
 * be dead. The code stays in src/lib/auth.jsx (signInGoogle /
 * signInWithOAuth('google')) — show the button again once Google
 * OAuth is configured in the Supabase dashboard.
 */
export default function Login() {
  const { t } = useI18n()

  const navigate = useNavigate()
  const { user, isAdmin, loading, configError, blocked, signInEmail, signUpEmail, resendConfirmation } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  // M19: mode is DERIVED from ?mode= during render, not stored in
  // state — clicking TopBar "Sign up" while already on /login changes
  // the URL and the form follows it at once (a useEffect + setMode
  // here used to leave the Sign-in form showing). switchMode only
  // updates the URL; the render derives the new mode from it.
  const mode = searchParams.get('mode') === 'signup' ? 'signup' : 'signin' // 'signin' | 'signup'
  useEffect(() => { setPageMeta({ title: mode === 'signup' ? 'Sign up' : 'Sign in', url: '/login' }); return resetPageMeta }, [mode])
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  // Item 06: the stable kind of the last failure (authErrorKind).
  // Only 'email-not-confirmed' shows the resend button — the kind,
  // not the message text, decides.
  const [errorKind, setErrorKind] = useState(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [resendBusy, setResendBusy] = useState(false)
  // Item 06: Turnstile token (null until the widget completes).
  // With no site key configured this stays null and the form works
  // exactly as before — turnstileRequired() is false without a key.
  const [captchaToken, setCaptchaToken] = useState(null)
  // FIX (review): Turnstile tokens are single-use — remount the widget
  // (new key) after every auth call so a retry gets a fresh token; and
  // if the script is blocked, fail open as documented (server gates).
  const [captchaNonce, setCaptchaNonce] = useState(0)
  const [captchaUnavailable, setCaptchaUnavailable] = useState(false)
  const resetCaptcha = () => {
    setCaptchaToken(null)
    setCaptchaNonce((n) => n + 1)
  }
  // Admin toggle (Site Settings, default ON): OFF hides the widget
  // and sends no captchaToken. Loading/error keeps ON (safe default,
  // login never breaks). Supabase Attack Protection is separate.
  const siteSettings = useSiteSettings()
  const settingsLoading = Boolean(siteSettings.isLoading ?? siteSettings.isPending) || siteSettings.isFetching
  const turnstileSiteKey = settingsLoading ? '' : effectiveTurnstileSiteKey(
    config.turnstileSiteKey,
    siteSettings.data?.settings?.turnstileEnabled,
  )
  const captchaBlocked = settingsLoading ||
    !captchaUnavailable && turnstileRequired(turnstileSiteKey, captchaToken)
  const showCaptchaRequired = !settingsLoading && captchaBlocked

  // Already signed in → go where you belong.
  useEffect(() => {
    if (loading || !user) return
    navigate(isAdmin ? '/admin' : '/', { replace: true })
  }, [user, isAdmin, loading, navigate])

  function goAfterSignIn(signedInUser) {
    const admin = ADMIN_EMAILS.includes(
      String(signedInUser?.email || '').trim().toLowerCase(),
    )
    navigate(admin ? '/admin' : '/', { replace: true })
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setErrorKind(null)
    setNotice('')
    // Item 06: with Turnstile configured the widget must complete
    // first. The button is disabled until then, so this is a belt
    // under the braces (e.g. Enter-key submit before the widget).
    if (captchaBlocked) {
      setError(t('auth.captchaRequired'))
      return
    }
    setBusy(true)
    if (mode === 'signup') {
      // L4: Supabase rejects passwords under 6 characters server-side —
      // say so specifically instead of the generic sign-in error.
      if (password.length < 6) {
        setError(t('auth.passwordTooShort'))
        setBusy(false)
        return
      }
      const { user: created, session, error: err } = await signUpEmail(email.trim(), password, captchaToken)
      setBusy(false)
      resetCaptcha()
      if (err || !created) {
        // M19/C10: a failed sign-up shows its OWN error — "email
        // already registered" must never read as a sign-in error.
        setErrorKind(authErrorKind(err, 'signup'))
        setError(t(mapAuthError(err, 'signup') || 'auth.signInError'))
        return
      }
      if (!session) {
        // Email confirmation is still required — tell the user plainly.
        setNotice(t('auth.confirmEmail'))
        setSearchParams({}, { replace: true })
        return
      }
      // Item #5: signup completed (no props — never the email or id).
      track(ANALYTICS_EVENTS.SIGNUP, {})
      captureEvent(ANALYTICS_EVENTS.SIGNUP, { method: 'email' })
      goAfterSignIn(created)
      return
    }
    const { user: signedIn, error: err } = await signInEmail(email.trim(), password, captchaToken)
    setBusy(false)
    resetCaptcha()
    if (err || !signedIn) {
      setErrorKind(authErrorKind(err, 'signin'))
      setError(t(mapAuthError(err, 'signin') || 'auth.signInError'))
      logEvent('warn', 'email sign-in failed', { method: 'email' })
      return
    }
    captureEvent('login', { method: 'email' })
    logEvent('info', 'email sign-in succeeded', { method: 'email' })
    goAfterSignIn(signedIn)
  }

  // Item 06: sign-in failed because the email is unconfirmed — offer
  // to resend the confirmation email. Supabase rate-limits resends
  // (60s per address; 2 emails/hour project-wide on the built-in
  // sender), so a failed resend shows its own mapped error.
  async function handleResend() {
    if (!email.trim() || resendBusy) return
    setResendBusy(true)
    setError('')
    setNotice('')
    let err
    try {
      ;({ error: err } = await resendConfirmation(email.trim(), captchaToken))
    } catch {
      err = { message: 'auth_recovery_failed' }
    } finally {
      setResendBusy(false)
      resetCaptcha()
    }
    if (err) {
      setErrorKind(authErrorKind(err, 'signin'))
      setError(t(mapAuthError(err, 'signin') || 'auth.signInError'))
      return
    }
    setErrorKind(null)
    setNotice(t('auth.confirmationResent'))
  }

  function switchMode(next) {
    setError('')
    setErrorKind(null)
    setNotice('')
    // Keep the URL in step with the form, so a reload or a shared
    // link opens the same mode. Mode is derived from the URL during
    // render, so this alone switches the form.
    setSearchParams(next === 'signup' ? { mode: 'signup' } : {}, { replace: true })
  }

  if (loading) {
    return (
      <div className="auth-loading" style={authLoadingStyles.container} aria-busy="true">
        <span className="sr-only" role="status">{t('common.loading')}</span>
        <div className="page-head">
          <div className="loading-skeleton" style={{ width: '55%', height: 32 }} aria-hidden="true" />
          <div style={{ marginTop: 8 }}><div className="loading-skeleton" style={{ width: '72%', height: 16 }} aria-hidden="true" /></div>
        </div>
        <div className="inline-form auth-loading__form" style={authLoadingStyles.form} aria-hidden="true">
          <div className="loading-skeleton auth-loading__label" style={authLoadingStyles.label} />
          <div className="loading-skeleton auth-loading__input" style={authLoadingStyles.input} />
          <div className="loading-skeleton auth-loading__label" style={authLoadingStyles.label} />
          <div className="loading-skeleton auth-loading__input" style={authLoadingStyles.input} />
          {config.turnstileSiteKey && (
            <div className="auth-captcha-slot" style={authLoadingStyles.captchaSlot}>
              <div className="loading-skeleton auth-loading__captcha" style={authLoadingStyles.captcha} />
              <div className="loading-skeleton auth-loading__captcha-note" style={authLoadingStyles.captchaNote} />
            </div>
          )}
          <div className="loading-skeleton auth-loading__button" style={authLoadingStyles.button} />
        </div>
        {mode === 'signin' && <div className="loading-skeleton auth-loading__link" style={authLoadingStyles.link} />}
        <div className="loading-skeleton auth-loading__consent" style={authLoadingStyles.consent} />
        <div className="loading-skeleton auth-loading__button auth-loading__switch" style={{ ...authLoadingStyles.button, ...authLoadingStyles.switch }} />
      </div>
    )
  }

  return (
    <div style={{ maxWidth: 420, margin: '0 auto' }}>
      <div className="page-head">
        <h1 className="page-head__title">{mode === 'signup' ? t('auth.signUp') : t('common.signIn')}</h1>
        <p className="page-head__sub">{mode === 'signup' ? t('auth.signUpHint') : t('auth.loginHint')}</p>
      </div>

      {/* Misconfigured backend (no Supabase) — sign-in
          is unavailable. The form below is disabled; this is the visible
          fail-closed state. */}
      {configError && (
        <p role="alert" className="form-error">{t('auth.configError')}</p>
      )}

      {/* Blocked account (migration 007): the last sign-in / session
          restore was refused because this account is blocked. */}
      {blocked && (
        <p role="alert" className="form-error">{t('auth.accountBlocked')}</p>
      )}

      <form onSubmit={handleSubmit} className="inline-form" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
        <label htmlFor="login-email">{t('auth.email')}</label>
        <input
          id="login-email"
          className="input"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          disabled={configError}
        />
        <label htmlFor="login-password">{t('auth.password')}</label>
        <input
          id="login-password"
          className="input"
          type="password"
          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={mode === 'signup' ? 6 : undefined}
          disabled={configError}
        />
        {error && <p role="alert" className="form-error">{error}</p>}
        {errorKind === 'email-not-confirmed' && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={handleResend}
            disabled={resendBusy || configError}
          >
            {resendBusy ? t('common.loading') : t('auth.resendConfirmation')}
          </button>
        )}
        {notice && <p role="status" className="topbar__notice">{notice}</p>}
        {/* Item 06: Turnstile renders only when a site key is
            configured; otherwise nothing appears here and the form
            works exactly as before. */}
        <div className={config.turnstileSiteKey ? 'auth-captcha-slot' : undefined} style={config.turnstileSiteKey ? authLoadingStyles.captchaSlot : undefined}>
          {turnstileSiteKey && (
            <TurnstileWidget
              key={captchaNonce}
              siteKey={turnstileSiteKey}
              onToken={setCaptchaToken}
              onUnavailable={() => setCaptchaUnavailable(true)}
            />
          )}
          {showCaptchaRequired && (
            <p role="status" className="topbar__notice">{t('auth.captchaRequired')}</p>
          )}
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy || configError || captchaBlocked}>
          {busy ? t('common.loading') : mode === 'signup' ? t('auth.signUp') : t('common.signIn')}
        </button>
      </form>

      {/* Item 06: forgot password (sign-in mode only). */}
      {mode === 'signin' && (
        <p style={{ marginTop: 12 }}>
          <Link className="tap-link" to="/forgot-password">{t('auth.forgotPassword')}</Link>
        </p>
      )}

      {/* Consent note (Fix 9): creating an account means agreeing to the
          Privacy Policy and Terms — linked, never buried. */}
      <p className="auth-consent">
        {t('auth.consentNote')}{' '}
        <Link to="/privacy">{t('legal.privacy')}</Link>
        {' '}{t('common.and')}{' '}
        <Link to="/terms">{t('legal.terms')}</Link>.
      </p>

      <div style={{ marginTop: 16 }}>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => switchMode(mode === 'signup' ? 'signin' : 'signup')}
          disabled={busy || configError}
        >
          {mode === 'signup' ? t('auth.switchToSignIn') : t('auth.switchToSignUp')}
        </button>
      </div>

      {/* Google sign-in hidden (27 Nov 2026): the Google provider is
          DISABLED in Supabase Auth, so the button would be dead.
          Re-enable by restoring the button below + handleGoogle()
          calling signInGoogle() from useAuth() — the OAuth code stays
          in src/lib/auth.jsx. The 'auth.signInGoogle' locale key is
          kept for that day. */}
    </div>
  )
}

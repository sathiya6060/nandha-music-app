import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../lib/i18n.js'
import { authErrorKind, mapAuthError } from '../lib/authHelpers.js'
import { config } from '../lib/config.js'
import { turnstileRequired, effectiveTurnstileSiteKey } from '../lib/turnstile.js'
import { useSiteSettings } from '../lib/adminStore.js'
import { useAuth } from '../lib/auth.jsx'
import TurnstileWidget from '../components/TurnstileWidget.jsx'
import { setPageMeta, resetPageMeta } from '../lib/pageMeta.js'

// Route '/forgot-password' — item 06, 29 Nov 2026.
//
// Sends the Supabase password-reset email (resetPasswordForEmail).
// The success message is deliberately neutral — "If an account
// exists for this email…" — so the page never confirms or denies
// whether an address has an account (user enumeration; see
// docs/auth.md). Rate-limit failures (per-address 60s cooldown, or
// the project-wide 2-emails/hour built-in sender cap) get their own
// distinct message via mapAuthError.
export default function ForgotPassword() {
  const { t } = useI18n()
  useEffect(() => { setPageMeta({ title: 'Forgot password', url: '/forgot-password' }); return resetPageMeta }, [])
  const { configError, requestPasswordReset } = useAuth()
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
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
  const settingsLoading = Boolean(siteSettings.isLoading ?? siteSettings.isPending)
  const turnstileSiteKey = settingsLoading ? '' : effectiveTurnstileSiteKey(
    config.turnstileSiteKey,
    siteSettings.data?.settings?.turnstileEnabled,
  )
  const captchaBlocked =
    !captchaUnavailable && turnstileRequired(turnstileSiteKey, captchaToken)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    if (captchaBlocked) {
      setError(t('auth.captchaRequired'))
      return
    }
    setBusy(true)
    let err
    try {
      ;({ error: err } = await requestPasswordReset(email.trim(), captchaToken))
    } catch {
      err = { message: 'auth_recovery_failed' }
    } finally {
      setBusy(false)
      resetCaptcha()
    }
    if (err) {
      // A config error is honest here; a rate-limit / sender error
      // names the wait or the setup gap. Any other failure still shows
      // the neutral sent copy — never leak whether the address has
      // an account.
      const kind = authErrorKind(err, 'signin')
      if (kind === 'config-error' || kind === 'rate-limited' || kind === 'email-rate-limited' || kind === 'email-not-authorized') {
        setError(t(mapAuthError(err, 'signin') || 'auth.signInError'))
        return
      }
      setSent(true)
      return
    }
    setSent(true)
  }

  return (
    <div style={{ maxWidth: 420, margin: '0 auto' }}>
      <div className="page-head">
        <h1 className="page-head__title">{t('auth.forgotPasswordTitle')}</h1>
        <p className="page-head__sub">{t('auth.forgotPasswordHint')}</p>
      </div>

      {configError && (
        <p role="alert" className="form-error">{t('auth.configError')}</p>
      )}

      {sent ? (
        <>
          <p role="status" className="topbar__notice">{t('auth.resetLinkSent')}</p>
          <p style={{ marginTop: 16 }}>
            <Link className="tap-link" to="/login">{t('auth.backToSignIn')}</Link>
          </p>
        </>
      ) : (
        <form onSubmit={handleSubmit} className="inline-form" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
          <label htmlFor="forgot-email">{t('auth.email')}</label>
          <input
            id="forgot-email"
            className="input"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          {error && <p role="alert" className="form-error">{error}</p>}
          {turnstileSiteKey && (
            <TurnstileWidget
            key={captchaNonce}
            siteKey={turnstileSiteKey}
            onToken={setCaptchaToken}
            onUnavailable={() => setCaptchaUnavailable(true)}
          />
          )}
          {captchaBlocked && (
            <p role="status" className="topbar__notice">{t('auth.captchaRequired')}</p>
          )}
          {/* Deliberately NOT disabled on configError: with no backend
              the submit still runs and requestPasswordReset answers
              with the config error, so the user gets the honest
              failure instead of a dead form. A disabled input also
              made the E2E submit path untestable in CI. */}
          <button type="submit" className="btn btn-primary" disabled={busy || captchaBlocked}>
            {busy ? t('common.loading') : t('auth.sendResetLink')}
          </button>
        </form>
      )}

      {!sent && (
        <p style={{ marginTop: 16 }}>
          <Link className="tap-link" to="/login">{t('auth.backToSignIn')}</Link>
        </p>
      )}
    </div>
  )
}

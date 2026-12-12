import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../lib/i18n.js'
import { supabase } from '../lib/supabase.js'
import {
  authErrorKind,
  mapAuthError,
  parseRecoveryHash,
  validateNewPassword,
} from '../lib/authHelpers.js'
import { useAuth } from '../lib/auth.jsx'
import { setPageMeta, resetPageMeta } from '../lib/pageMeta.js'

// Route '/reset-password' — item 06, 29 Nov 2026.
//
// Supabase emails this URL as the reset redirect (see
// requestPasswordReset in auth.jsx). The link carries either a hash
// fragment (#access_token=…&type=recovery, implicit flow) or a ?code=
// (PKCE flow); supabase-js (detectSessionInUrl) exchanges it for a
// recovery session on load, and getSession() below sees it.
//
// States:
//   checking — waiting for the recovery session (or its absence).
//   ready    — a recovery session exists; the new-password form shows.
//   invalid  — no session after a short wait, or the URL hash carries
//              an auth error (otp_expired: link expired / already
//              used). Clear message + a request-a-new-link action.
//   done     — password updated.
// An expired link never shows the form: updateUser without a live
// recovery session would fail anyway, so the page says so up front.
export default function ResetPassword() {
  const { t } = useI18n()
  useEffect(() => { setPageMeta({ title: 'Reset password', url: '/reset-password' }); return resetPageMeta }, [])
  const { loading, configError, updatePassword } = useAuth()
  // A dead link announces itself in the URL hash
  // (#error=access_denied&error_code=otp_expired) — read it once, up
  // front, so the page starts in the invalid state instead of
  // setting state synchronously inside the effect below.
  const [hashError] = useState(() =>
    parseRecoveryHash(typeof window !== 'undefined' ? window.location.hash : ''),
  )
  // SECURITY FIX (review): any existing session used to open the
  // new-password form, so anyone holding a signed-in device could change
  // the password with no old password and no email link. Only a real
  // recovery link (hash type=recovery or PKCE ?code=) counts.
  const [fromRecoveryLink] = useState(() => {
    if (typeof window === 'undefined') return false
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const query = new URLSearchParams(window.location.search)
    return hash.get('type') === 'recovery' || query.has('code')
  })
  const [state, setState] = useState(hashError ? 'invalid' : 'checking') // checking | ready | invalid | done
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (loading || configError || !supabase || hashError) return undefined
    let settled = false
    const finish = (ok) => {
      if (settled) return
      settled = true
      setState(ok ? 'ready' : 'invalid')
    }
    // The session may already exist (detectSessionInUrl ran at client
    // creation); the listener covers a recovery event landing after
    // mount. Either way, 3s without a session means no live link.
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (data?.session?.user && fromRecoveryLink) finish(true)
      })
      .catch(() => {})
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (
        session?.user &&
        (event === 'PASSWORD_RECOVERY' || (event === 'SIGNED_IN' && fromRecoveryLink))
      ) finish(true)
    })
    const timer = setTimeout(() => finish(false), 3000)
    return () => {
      clearTimeout(timer)
      listener?.subscription?.unsubscribe()
    }
  }, [loading, configError, hashError, fromRecoveryLink])

  // Unconfigured (CI / no backend): no recovery session can exist,
  // so 'checking' is really a dead link — derive the invalid display
  // state instead of setting state in the effect (oxlint flags
  // setState-in-effect). The config-error alert above already
  // explains the backend gap; the invalid copy below says the link
  // itself is dead. Derived, not stored, so no extra render pass.
  const shownState = state === 'checking' && (configError || !supabase) ? 'invalid' : state

  async function handleSubmit(e) {
    e.preventDefault()
    const problem = validateNewPassword(password, confirm)
    if (problem) {
      setError(t(problem))
      return
    }
    setBusy(true)
    setError('')
    let err
    try {
      ;({ error: err } = await updatePassword(password))
    } catch {
      err = { message: 'auth_recovery_failed' }
    } finally {
      setBusy(false)
    }
    if (err) {
      setError(t(mapAuthError(err, 'signin') || 'auth.signInError'))
      // The recovery session died between load and submit (expired
      // token) — back to the invalid-link state, not a bare error.
      if (authErrorKind(err, 'signin') === 'expired-link') setState('invalid')
      return
    }
    setState('done')
  }

  return (
    <div style={{ maxWidth: 420, margin: '0 auto' }}>
      <div className="page-head">
        <h1 className="page-head__title">{t('auth.resetPasswordTitle')}</h1>
        <p className="page-head__sub">{t('auth.resetPasswordHint')}</p>
      </div>

      {!loading && configError && (
        <p role="alert" className="form-error">{t('auth.configError')}</p>
      )}

      {shownState === 'checking' && (
        <p role="status">{t('auth.checkingLink')}</p>
      )}

      {/* No !configError gate: the invalid-link state is true even
          when unconfigured (no recovery session can exist without a
          backend) — the config-error alert above already explains
          the backend gap, and gating this hid the dead-link state
          in CI entirely. */}
      {shownState === 'invalid' && (
        <>
          <p role="alert" className="form-error">{t('auth.resetLinkInvalid')}</p>
          <p>{t('auth.resetLinkInvalidHint')}</p>
          <p style={{ marginTop: 16 }}>
            <Link to="/forgot-password">{t('auth.requestNewLink')}</Link>
          </p>
        </>
      )}

      {shownState === 'ready' && (
        <form onSubmit={handleSubmit} className="inline-form" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
          <label htmlFor="reset-password">{t('auth.newPassword')}</label>
          <input
            id="reset-password"
            className="input"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
          />
          <label htmlFor="reset-confirm">{t('auth.confirmPassword')}</label>
          <input
            id="reset-confirm"
            className="input"
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
            minLength={6}
          />
          {error && <p role="alert" className="form-error">{error}</p>}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? t('common.loading') : t('auth.setNewPassword')}
          </button>
        </form>
      )}

      {shownState === 'done' && (
        <>
          <p role="status" className="topbar__notice">{t('auth.resetPasswordSuccess')}</p>
          <p style={{ marginTop: 16 }}>
            <Link to="/login">{t('auth.signInAgain')}</Link>
          </p>
        </>
      )}
    </div>
  )
}

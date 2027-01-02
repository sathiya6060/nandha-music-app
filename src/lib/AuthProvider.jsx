// AuthProvider (item 10, 29 Nov 2026): moved verbatim out of
// lib/auth.jsx, which must only export the useAuth hook (+ the
// AuthContext object it reads) — react/only-export-components.
// App.jsx imports it from here. The session-restore effect below
// keeps its 28 Nov 2026 deep-link ordering (apply the session
// FIRST, then clear loading).
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { AuthContext, checkAdminRpc, checkArtistRpc, isSupabaseConfigured } from './auth.jsx'
import {
  checkBlockedStatus,
  resolveRole,
} from './authHelpers.js'
import { reportError } from './monitoring.js'
import { clearSyncUser } from './userLibrary.js'

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [role, setRole] = useState('listener')
  // Item 10 (29 Nov 2026): loading starts true only when a session
  // can exist — when Supabase is not configured there is no session
  // to settle, so it starts false. The lazy init replaces the
  // setLoading(false) the mount effect used to run in the
  // misconfigured branch (react/set-state-in-effect).
  const [loading, setLoading] = useState(() => isSupabaseConfigured())
  // True when Supabase is not configured: sign-in is then unavailable
  // and the login page must say so. Lazy init (item 10, 29 Nov 2026):
  // the value is fixed for the session (env vars are build-time), so
  // deriving it here replaces the setConfigError() calls the mount
  // effect used to run — no set-state-in-effect.
  const [configError] = useState(() => !isSupabaseConfigured())
  // True when the last sign-in / session restore was refused because
  // the account is blocked — the Login page shows the blocked message.
  const [blocked, setBlocked] = useState(false)
  // is_admin() RPC result for the current session (null = pending or
  // unavailable — the allowlist decides UI routing until it resolves).
  const [adminRpc, setAdminRpc] = useState(null)
  const adminRpcForUserRef = useRef(null)
  // 018 (C-M3): is_artist() RPC result, same shape. The DB artist
  // role was never read client-side — artists resolved to listener
  // from app_metadata, which is never set anywhere.
  const [artistRpc, setArtistRpc] = useState(null)
  const artistRpcForUserRef = useRef(null)
  // P1-1 (5 Dec 2026 audit): session-expiry banner state. True only
  // when a live session dies unexpectedly (dead refresh token) —
  // never after an explicit sign-out or a blocked-account refusal,
  // both of which sign out through this provider (suppress ref).
  const [sessionExpired, setSessionExpired] = useState(false)
  const hadSessionRef = useRef(false)
  const suppressExpiryRef = useRef(false)
  // Review #5: ordering guard for session applies. Every auth event,
  // sign-in and sign-out takes a new sequence number; an
  // applySessionUser whose blocked-check RPC resolves after a newer
  // event (e.g. TOKEN_REFRESHED's check landing after Sign out) must
  // not re-set the user — the UI would look signed in with no session.
  const applySeqRef = useRef(0)
  // Bumped on every sign-out (explicit or SIGNED_OUT event): a sign-in
  // that resolves after a sign-out must not re-set the user.
  const signOutGenRef = useRef(0)

  // Resolve the role RPCs once for this session's user (guarded by
  // the refs, so re-renders and repeat auth events never re-call
  // them). Both RPCs run in parallel and the role is set ONCE from
  // their combined result — setting it in each .then would flash a
  // wrong role while the second RPC is still pending.
  const resolveRoleRpcsOnce = (sbUser) => {
    if (!sbUser || adminRpcForUserRef.current === sbUser.id) return
    adminRpcForUserRef.current = sbUser.id
    artistRpcForUserRef.current = sbUser.id
    void Promise.all([checkAdminRpc(supabase), checkArtistRpc(supabase)]).then(
      ([admin, artist]) => {
        if (adminRpcForUserRef.current === sbUser.id) {
          setAdminRpc(admin)
          setArtistRpc(artist)
          setRole(resolveRole(sbUser, admin, artist))
        }
      },
    )
  }

  // Apply a session user: enforce `blocked` first, then the role RPCs.
  const applySessionUser = async (sbUser) => {
    const seq = ++applySeqRef.current
    if (!sbUser) {
      signOutGenRef.current += 1
      // No session (sign-out, expiry, or a restore that found none):
      // clear the previous account's local library so the next
      // person on the device inherits nothing. Guest data is kept.
      clearSyncUser()
      hadSessionRef.current = false
      setUser(null)
      setRole('listener')
      setAdminRpc(null)
      adminRpcForUserRef.current = null
      setArtistRpc(null)
      artistRpcForUserRef.current = null
      setBlocked(false)
      return
    }
    const isBlocked = await checkBlockedStatus(supabase, sbUser.id)
    // Review #5: a newer auth event / sign-in / sign-out superseded
    // this apply while the RPC was in flight — leave the state alone.
    if (seq !== applySeqRef.current) return
    if (isBlocked) {
      // Blocked: sign out at once and refuse the session. This is a
      // provider-initiated sign-out — no session-expiry banner.
      suppressExpiryRef.current = true
      try {
        await supabase.auth.signOut()
      } catch {
        // Already signed out — the local state below is what matters.
      }
      // Refused session: its local library must not stay behind.
      clearSyncUser()
      hadSessionRef.current = false
      setUser(null)
      setRole('listener')
      setAdminRpc(null)
      adminRpcForUserRef.current = null
      setArtistRpc(null)
      artistRpcForUserRef.current = null
      setBlocked(true)
      return
    }
    setBlocked(false)
    hadSessionRef.current = true
    setSessionExpired(false)
    setUser(sbUser)
    setRole(resolveRole(sbUser, null))
    resolveRoleRpcsOnce(sbUser)
  }

  useEffect(() => {
    if (isSupabaseConfigured()) {
      let mounted = true
      // 28 Nov 2026 — deep-link race (admin editor direct-load bounce):
      // loading used to clear BEFORE the session user was applied —
      // applySessionUser awaits the blocked check, so a full load of a
      // deep /admin URL saw loading=false + user=null, the admin gate
      // sent /login, and Login bounced the signed-in admin to /admin.
      // The editor (and every deep admin URL) only worked via in-app
      // navigation. Apply the session FIRST, then clear loading — the
      // gate never sees a half-ready state. A failed restore still
      // clears loading (fail closed: user stays null → /login, which
      // is correct there). Role is already the allowlist value by then
      // (resolveRole(sbUser, null) → 'admin' for the admin email), so
      // the gate passes as soon as loading clears.
      const settleSession = async (sbUser) => {
        try {
          await applySessionUser(sbUser || null)
        } catch {
          // Restore failed — user stays null, gate sends /login.
        } finally {
          if (mounted) setLoading(false)
        }
      }
      supabase.auth
        .getSession()
        .then(({ data }) => {
          if (!mounted) return
          void settleSession(data?.session?.user)
        })
        .catch(() => {
          if (mounted) setLoading(false)
        })

      const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
        // P1-1: a SIGNED_OUT with no session while we held a live
        // session — and did not initiate it (explicit sign-out /
        // blocked refusal set the suppress flag) — means the refresh
        // token died. Flag it so App shows the expiry banner instead
        // of silently dropping the user to guest.
        if (event === 'SIGNED_OUT' && !session?.user) {
          if (hadSessionRef.current && !suppressExpiryRef.current) {
            setSessionExpired(true)
          }
          suppressExpiryRef.current = false
        }
        void settleSession(session?.user)
      })
      return () => {
        mounted = false
        listener?.subscription?.unsubscribe()
      }
    }

    // MISCONFIGURED — no Supabase: nothing to restore. The lazy
    // inits above already hold the fail-closed state (user null,
    // role 'listener', loading false, configError true).
    return undefined
    // applySessionUser only uses state setters + a ref (both stable).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const signInEmail = async (email, password, captchaToken) => {
    if (!isSupabaseConfigured()) {
      // No backend — refuse sign-in.
      return { user: null, error: { message: 'config_error' } }
    }
    // Review #5: supersede any older in-flight session apply, and
    // remember the sign-out generation this sign-in started in.
    applySeqRef.current += 1
    const outGen = signOutGenRef.current
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
      ...(captchaToken ? { options: { captchaToken } } : {}),
    })
    if (error || !data?.user) {
      return { user: null, error: error || { message: 'Invalid login credentials' } }
    }
    if (await checkBlockedStatus(supabase, data.user.id)) {
      suppressExpiryRef.current = true
      try {
        await supabase.auth.signOut()
      } catch {
        // Ignore — the local state below refuses the sign-in.
      }
      clearSyncUser()
      hadSessionRef.current = false
      setUser(null)
      setRole('listener')
      setBlocked(true)
      return { user: null, error: { message: 'account_blocked' } }
    }
    // Review #5: the user signed out while this sign-in was in
    // flight — do not bring the session back in the UI.
    if (outGen !== signOutGenRef.current) {
      return { user: null, error: { message: 'signed_out' } }
    }
    setBlocked(false)
    hadSessionRef.current = true
    setSessionExpired(false)
    setUser(data.user)
    setRole(resolveRole(data.user, null))
    resolveRoleRpcsOnce(data.user)
    return { user: data.user, error: null }
  }

  const signUpEmail = async (email, password, captchaToken) => {
    if (!isSupabaseConfigured()) {
      // No backend — refuse sign-up.
      return { user: null, session: null, error: { message: 'config_error' } }
    }
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      ...(captchaToken ? { options: { captchaToken } } : {}),
    })
    // FIX: a confirmation-pending sign-up has NO session. Setting the
    // user anyway made the UI look signed in while every authenticated
    // call (full-song mint, library sync) failed. Only a session signs in.
    if (!error && data?.user && data.session) {
      hadSessionRef.current = true
      setUser(data.user)
      setRole(resolveRole(data.user, null))
      resolveRoleRpcsOnce(data.user)
    }
    // data.session is null when email confirmation is required — the
    // caller shows the confirm-email hint in that case.
    return { user: data?.user || null, session: data?.session || null, error }
  }

  const signInGoogle = async () => {
    if (!isSupabaseConfigured()) {
      // No backend — refuse sign-in.
      return { user: null, error: { message: 'config_error' } }
    }
    const { data, error } = await supabase.auth.signInWithOAuth({ provider: 'google' })
    return { user: data?.user || null, error }
  }

  const signOut = async () => {
    if (!isSupabaseConfigured()) {
      setUser(null)
      setRole('listener')
      return { error: null }
    }
    // Review #5: invalidate any in-flight session apply, so a late
    // blocked-check result can never re-set the user after sign-out.
    applySeqRef.current += 1
    signOutGenRef.current += 1
    // Explicit sign-out never triggers the expiry banner.
    suppressExpiryRef.current = true
    let error = null
    try {
      const res = await supabase.auth.signOut()
      error = res?.error || null
    } catch (err) {
      // A thrown sign-out failed too — re-arm the banner (see below).
      suppressExpiryRef.current = false
      throw err
    }
    if (error) {
      // A failed sign-out leaves the session alive: re-arm the expiry
      // banner for a later real expiry (it used to stay suppressed).
      suppressExpiryRef.current = false
    } else {
      // Signed out: the next person on this device starts clean.
      clearSyncUser()
      hadSessionRef.current = false
      setSessionExpired(false)
      setUser(null)
      setRole('listener')
      setAdminRpc(null)
      adminRpcForUserRef.current = null
      setArtistRpc(null)
      artistRpcForUserRef.current = null
      setBlocked(false)
    }
    return { error }
  }

  // P1-1 (5 Dec 2026 audit): recovery methods the pages already
  // called but the provider never exposed. Each returns { error }
  // and never throws — a network throw becomes a mapped error object
  // (and a reportError), so page busy state always clears.
  const recoveryCall = async (op, run) => {
    if (!isSupabaseConfigured()) return { error: { message: 'config_error' } }
    try {
      const { error } = await run()
      return { error: error || null }
    } catch (err) {
      reportError(err, { source: 'auth', op })
      return { error: { message: err?.message || 'auth_recovery_failed' } }
    }
  }

  const requestPasswordReset = (email, captchaToken) =>
    recoveryCall('password_reset_request', () =>
      supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
        ...(captchaToken ? { captchaToken } : {}),
      }),
    )

  const updatePassword = (password) =>
    recoveryCall('password_update', () => supabase.auth.updateUser({ password }))

  const resendConfirmation = (email, captchaToken) =>
    recoveryCall('confirmation_resend', () =>
      supabase.auth.resend({
        type: 'signup',
        email,
        options: {
          emailRedirectTo: `${window.location.origin}/login`,
          ...(captchaToken ? { captchaToken } : {}),
        },
      }),
    )

  const dismissSessionExpired = () => setSessionExpired(false)

  const value = useMemo(
    () => ({
      user,
      role,
      isAdmin: role === 'admin',
      isArtist: role === 'artist',
      configError,
      // True when the account is blocked (migration 007). The Login
      // page reads this after a refused session restore.
      blocked,
      // Which source decided the current role: 'rpc' once the role
      // RPCs answered, 'allowlist' while they are pending or
      // unavailable.
      adminSource: adminRpc === null ? 'allowlist' : 'rpc',
      // True when Supabase reports the session email as confirmed
      // (null when confirmation is disabled or not applicable).
      emailConfirmed: user ? Boolean(user.email_confirmed_at) : null,
      signInEmail,
      signUpEmail,
      signInGoogle,
      signOut,
      requestPasswordReset,
      updatePassword,
      resendConfirmation,
      sessionExpired,
      dismissSessionExpired,
      loading,
    }),
    // signIn*/signOut are stable closures over state setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, role, configError, loading, blocked, adminRpc, artistRpc, sessionExpired],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

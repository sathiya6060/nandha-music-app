// AuthProvider (item 10, 29 Nov 2026): moved verbatim out of
// lib/auth.jsx, which must only export the useAuth hook (+ the
// AuthContext object it reads) — react/only-export-components.
// App.jsx imports it from here. The session-restore effect below
// keeps its 28 Nov 2026 deep-link ordering (apply the session
// FIRST, then clear loading).
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './supabase.js'
import { AuthContext, checkAdminRpc, isSupabaseConfigured } from './auth.jsx'
import {
  checkBlockedStatus,
  resolveRole,
} from './authHelpers.js'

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

  // Resolve the admin RPC once for this session's user (guarded by
  // the ref, so re-renders and repeat auth events never re-call it).
  const resolveAdminOnce = (sbUser) => {
    if (!sbUser || adminRpcForUserRef.current === sbUser.id) return
    adminRpcForUserRef.current = sbUser.id
    void checkAdminRpc(supabase).then((rpc) => {
      if (adminRpcForUserRef.current === sbUser.id) {
        setAdminRpc(rpc)
        setRole(resolveRole(sbUser, rpc))
      }
    })
  }

  // Apply a session user: enforce `blocked` first, then the admin RPC.
  const applySessionUser = async (sbUser) => {
    if (!sbUser) {
      setUser(null)
      setRole('listener')
      setAdminRpc(null)
      adminRpcForUserRef.current = null
      setBlocked(false)
      return
    }
    if (await checkBlockedStatus(supabase, sbUser.id)) {
      // Blocked: sign out at once and refuse the session.
      try {
        await supabase.auth.signOut()
      } catch {
        // Already signed out — the local state below is what matters.
      }
      setUser(null)
      setRole('listener')
      setAdminRpc(null)
      adminRpcForUserRef.current = null
      setBlocked(true)
      return
    }
    setBlocked(false)
    setUser(sbUser)
    setRole(resolveRole(sbUser, null))
    resolveAdminOnce(sbUser)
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

      const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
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

  const signInEmail = async (email, password) => {
    if (!isSupabaseConfigured()) {
      // No backend — refuse sign-in.
      return { user: null, error: { message: 'config_error' } }
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error || !data?.user) {
      return { user: null, error: error || { message: 'Invalid login credentials' } }
    }
    if (await checkBlockedStatus(supabase, data.user.id)) {
      try {
        await supabase.auth.signOut()
      } catch {
        // Ignore — the local state below refuses the sign-in.
      }
      setUser(null)
      setRole('listener')
      setBlocked(true)
      return { user: null, error: { message: 'account_blocked' } }
    }
    setBlocked(false)
    setUser(data.user)
    setRole(resolveRole(data.user, null))
    resolveAdminOnce(data.user)
    return { user: data.user, error: null }
  }

  const signUpEmail = async (email, password) => {
    if (!isSupabaseConfigured()) {
      // No backend — refuse sign-up.
      return { user: null, session: null, error: { message: 'config_error' } }
    }
    const { data, error } = await supabase.auth.signUp({ email, password })
    if (!error && data?.user) {
      setUser(data.user)
      setRole(resolveRole(data.user, null))
      // Only resolve the admin RPC once a real session exists — a
      // confirmation-pending sign-up has no session yet, and its RPC
      // answer (false) must not stick for the later sign-in.
      if (data.session) resolveAdminOnce(data.user)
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
    const { error } = await supabase.auth.signOut()
    if (!error) {
      setUser(null)
      setRole('listener')
      setAdminRpc(null)
      adminRpcForUserRef.current = null
      setBlocked(false)
    }
    return { error }
  }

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
      // Which source decided the current role: 'rpc' once is_admin()
      // answered, 'allowlist' while it is pending or unavailable.
      adminSource: adminRpc === null ? 'allowlist' : 'rpc',
      // True when Supabase reports the session email as confirmed
      // (null when confirmation is disabled or not applicable).
      emailConfirmed: user ? Boolean(user.email_confirmed_at) : null,
      signInEmail,
      signUpEmail,
      signInGoogle,
      signOut,
      loading,
    }),
    // signIn*/signOut are stable closures over state setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, role, configError, loading, blocked, adminRpc],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// Auth — Supabase Auth only. There is no demo mode: when Supabase is
// not configured, sign-in is unavailable and the login page shows a
// configuration error (fail-closed).
//
// Admin authority (contract with migration 005 + 007, Area C-ADMIN):
// the client calls supabase.rpc('is_admin') ONCE per session and uses
// its result as the isAdmin source of truth — the DB user_roles row
// decides, not the email. If the RPC errors (e.g. migration 005 not
// applied yet), the ADMIN_EMAILS allowlist is the fallback FOR UI
// ROUTING ONLY (a console warning is logged), because RLS still
// enforces every write server-side. Blocked users
// (migration 007: profiles.blocked, via the is_blocked() RPC) cannot
// sign in and cannot restore a session — they are signed out at once
// and the Login page shows the blocked message.
//
// Item 10 (29 Nov 2026): the AuthProvider component lives in
// AuthProvider.jsx — this file only exports the context + the useAuth
// hook (react/only-export-components).
import { createContext, useContext } from 'react'
import { supabase } from './supabase.js'

// The pure auth helpers (ADMIN_EMAILS, roleFromSupabaseUser,
// resolveRole, mapAuthError, checkBlockedStatus) live in
// authHelpers.js — auth.jsx only exports the context + hook, so
// react(only-export-components) stays quiet. Login.jsx imports
// ADMIN_EMAILS / mapAuthError from authHelpers.js directly.

/** Call the is_admin() RPC once; null on any failure (allowlist fallback). */
export async function checkAdminRpc(client) {
  try {
    const { data, error } = await client.rpc('is_admin')
    if (error) throw error
    return typeof data === 'boolean' ? data : null
  } catch (err) {
    console.warn(
      '[auth] is_admin RPC failed — using the email allowlist for UI routing only '
        + '(writes are still enforced by RLS):',
      err?.message || err,
    )
    return null
  }
}

export function isSupabaseConfigured() {
  return Boolean(
    supabase &&
      import.meta.env?.VITE_SUPABASE_URL &&
      import.meta.env?.VITE_SUPABASE_ANON_KEY,
  )
}

export const AuthContext = createContext(null)

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

// Admin error surface — role-warning state, error classification,
// localised admin messages, post-write invalidation.
// Split from supabaseAdmin.js (item #11, 29 Nov 2026):
// verbatim move, behaviour identical.

import { isSupabaseConfigured } from '../supabase.js'
import { invalidateCatalog } from '../cache.js'
import { reportError } from '../monitoring.js'
import { clearCatalogRowCache } from '../catalog/catalogState.js'

// ---------------------------------------------------------------------------
// Admin role warning (M4) — a visible "admin role not set up" indicator
// in the admin shell. Set when an admin call fails with an RLS or
// permission error; cleared by the next successful admin write (i.e.
// once the user_roles row exists, it disappears by itself).
// ---------------------------------------------------------------------------
let roleWarning = false
const roleWarningListeners = new Set()

export function getAdminRoleWarning() {
  return roleWarning
}

/** Subscribe to role-warning changes; returns an unsubscribe function. */
export function onAdminRoleWarning(listener) {
  roleWarningListeners.add(listener)
  return () => roleWarningListeners.delete(listener)
}

function setAdminRoleWarning(value) {
  if (roleWarning === value) return
  roleWarning = value
  for (const fn of roleWarningListeners) fn(value)
}

// Called for every admin error surfaced to the UI. ONLY a genuine
// row-level-security failure raises the shell indicator (H5): a
// missing table GRANT (42501), a storage-bucket policy failure, or a
// network error is a different problem with its own message, and the
// flag clears when the error kind changes — a stale "role not set up"
// banner must never stick for the session.
let lastAdminErrorKind = null
function noteAdminErrorKind(kind) {
  if (kind === 'rls') {
    lastAdminErrorKind = 'rls'
    setAdminRoleWarning(true)
    return
  }
  if (lastAdminErrorKind === 'rls') setAdminRoleWarning(false)
  lastAdminErrorKind = kind
}

/** True when admin writes should go to Supabase (not localStorage). */
export function supabaseWritesEnabled() {
  return isSupabaseConfigured
}

/** Classify a Supabase/storage error for the admin UI. */
// An error WE threw with a user-facing sentence (plain Error, no
// PostgREST/Postgres code/details) is safe to show; anything from the
// database or storage API is not.
export function isAppMessage(error) {
  if (!error || typeof error !== 'object') return false
  if (error.code || error.details || error.hint || error.statusCode || error.status) return false
  const message = String(error.message || '')
  return message.length > 0 && message.length <= 200 && !/relation|column|policy|constraint|violates|syntax|function|permission/i.test(message)
}

function classifySupabaseError(error) {
  const message = String(error?.message || error || '')
  const code = String(error?.code || '')
  if (code === 'audio-bucket-missing') {
    return { kind: 'audio-bucket', message }
  }
  if (/bucket not found/i.test(message) || /BucketNotFound/i.test(message)) {
    return { kind: 'covers-bucket', message }
  }
  // H5: a storage RLS failure (bucket policy) is NOT a missing admin
  // role — it gets its own message and never raises the role banner.
  // Storage uploaders tag these with code 'storage-rls' (see
  // uploadAudio/uploadCover); the message check covers errors that
  // arrive untagged.
  if (code === 'storage-rls') {
    return { kind: 'storage', message }
  }
  if (/row-level security/i.test(message)) {
    return { kind: 'rls', message }
  }
  // H5: 42501 / "permission denied for table" is a missing GRANT, not
  // a missing admin role. It keeps its own message (dbPermissionsMissing)
  // and must NOT raise the role banner.
  if (/permission denied for table/i.test(message) || code === '42501') {
    return { kind: 'permissions', message }
  }
  if (/Failed to fetch|NetworkError|network/i.test(message)) {
    return { kind: 'network', message }
  }
  return { kind: 'unknown', message }
}

/**
 * Localised admin-facing message for a failed write. `t` is the i18n
 * translate function; the raw detail is appended for unknown errors so
 * the admin can report it.
 */
export function adminErrorMessage(error, t) {
  const { kind, message } = classifySupabaseError(error)
  noteAdminErrorKind(kind)
  // Item #4: every admin write failure surfaced to the UI is also
  // reported (tagged op 'write' + the classified kind) — with no DSN
  // this is ring-buffer-only, nothing leaves the device.
  reportError(error, { source: 'supabaseAdmin', op: 'write', kind })
  if (kind === 'rls') return t('admin.roleNotSetup')
  if (kind === 'covers-bucket') return t('admin.coversBucketMissing')
  if (kind === 'audio-bucket') return t('admin.audioBucketMissing')
  if (kind === 'permissions') return t('admin.dbPermissionsMissing')
  // SECURITY FIX (review): raw DB/storage text (table names, policy
  // names, constraint details) is no longer shown in the UI. The full
  // error still goes to reportError above for debugging; known app
  // errors (plain sentences we throw ourselves) are still shown.
  if (isAppMessage(error)) return `${t('admin.saveFailed')} — ${message}`
  return t('admin.saveFailed')
}

export function adminDeleteErrorMessage(error, t) {
  const { kind, message } = classifySupabaseError(error)
  noteAdminErrorKind(kind)
  reportError(error, { source: 'supabaseAdmin', op: 'delete', kind })
  if (kind === 'rls') return t('admin.roleNotSetup')
  if (kind === 'permissions') return t('admin.dbPermissionsMissing')
  if (isAppMessage(error)) return `${t('admin.deleteFailed')} — ${message}`
  return t('admin.deleteFailed')
}

/** Invalidate public + admin caches after a successful write. */
export async function invalidateAfterWrite(trackId) {
  clearCatalogRowCache()
  // A write succeeded, so the DB role/grants work — clear the warning.
  setAdminRoleWarning(false)
  lastAdminErrorKind = null
  await invalidateCatalog(trackId)
}

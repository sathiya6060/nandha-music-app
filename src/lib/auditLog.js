// Nandha Music — admin audit log client (backlog item #14).
//
// Writes go through the SECURITY DEFINER RPC log_admin_action()
// (migration 012): the function enforces is_admin() server-side and
// derives the actor (id + email) from the caller's JWT — the client
// NEVER supplies the actor, so a log entry cannot be forged under
// another admin's name. Reads are a plain select on
// admin_audit_log, which RLS restricts to admins (non-admins get 0
// rows / an error, never the log).
//
// Logging is BEST-EFFORT by design: logAdminAction() NEVER throws.
// An audit write must never fail (or delay) the admin write it
// records — a failed log is a console warning, and the admin action
// itself still succeeds. The server is the authority; this module is
// only the messenger.
//
// The action/entity allowlists below mirror the CHECK constraints in
// 012_audit_log.sql exactly — a typo fails fast here (false + warn)
// instead of as a DB check error. Keep the two in sync.
import { supabase } from './supabase.js'
import { reportError } from './monitoring.js'

export const AUDIT_ACTIONS = [
  'track.create',
  'track.update',
  'track.delete',
  'track.publish',
  'album.create',
  'album.update',
  'album.delete',
  'artist.create',
  'artist.update',
  'artist.delete',
  'playlist.create',
  'playlist.update',
  'playlist.delete',
  'lyrics.update',
  'user.role_change',
  'user.block_change',
  // 020 (M2): self-deletion, logged server-side by delete-account.
  'user.delete',
  // 039: admin site-settings change (Turnstile toggle).
  'settings.update',
]

export const AUDIT_ENTITIES = ['track', 'album', 'artist', 'playlist', 'lyrics', 'user', 'settings']

export const AUDIT_LOG_LIMIT = 100

/**
 * Record one admin action. Never throws; returns true when the RPC
 * accepted the entry, false otherwise (invalid action/entity, no
 * client, or an RPC error — e.g. migration 012 not applied yet, or
 * the caller is not an admin). Fire-and-forget from admin writes:
 * `void logAdminAction(...)` after the write succeeds.
 */
export async function logAdminAction(action, entity, entityId, details) {
  if (!AUDIT_ACTIONS.includes(action) || !AUDIT_ENTITIES.includes(entity)) {
    reportError(new Error('unknown audit action/entity'), { source: 'auditLog' })
    return false
  }
  if (!supabase) return false
  try {
    const { error } = await supabase.rpc('log_admin_action', {
      p_action: action,
      p_entity: entity,
      p_entity_id: entityId == null ? null : String(entityId),
      p_details: details && typeof details === 'object' ? details : {},
    })
    if (error) {
      reportError(error, { source: 'auditLog' })
      return false
    }
    return true
  } catch (err) {
    reportError(err, { source: 'auditLog' })
    return false
  }
}

/**
 * Read the newest audit entries (admin-only via RLS). Throws on
 * error so the Audit Log view can show it; a non-admin caller gets
 * the RLS error / 0 rows from the server, never the log.
 */
export async function fetchAuditLog({ limit = AUDIT_LOG_LIMIT } = {}) {
  if (!supabase) throw new Error('Supabase is not configured')
  const { data, error } = await supabase
    .from('admin_audit_log')
    .select('id, actor_id, actor_email, action, entity, entity_id, details, created_at')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return Array.isArray(data) ? data : []
}

/**
 * One-line summary of a details object for the log table
 * ("title: Marakka Mudiyuma · status: published"). Pure, exported
 * for tests. Unknown shapes fall back to short JSON.
 */
export function formatAuditDetails(details) {
  if (!details || typeof details !== 'object') return '—'
  const parts = []
  for (const [key, value] of Object.entries(details)) {
    if (value === null || value === undefined || value === '') continue
    parts.push(`${key}: ${String(value)}`)
  }
  if (parts.length === 0) return '—'
  const text = parts.join(' · ')
  return text.length > 120 ? `${text.slice(0, 117)}…` : text
}

// Audit Log — admin-only view of public.admin_audit_log (item #14,
// migration 012). Newest first, last 100 entries: who did what,
// to which entity, and when. Entries are written server-side by
// log_admin_action() (the actor comes from the caller's JWT, never
// from the client) and are append-only — RLS allows admins to read
// only, so a non-admin sees an error / 0 rows, never the log.
// If migration 012 is not applied yet the select errors and this
// page says so with a retry — it never shows an empty table as if
// there were no entries.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { fetchAuditLog, formatAuditDetails, AUDIT_LOG_LIMIT } from '../lib/auditLog.js'
import { useI18n } from '../lib/i18n.js'
import './dashboard.css'

export default function AuditLog() {
  const { t, lang } = useI18n()
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(Boolean(supabase))
  const [error, setError] = useState('')
  // "Not configured" is derived during render, not set in an effect.
  const shownError = !supabase ? t('admin.dbNotConnected') : error

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    if (!supabase) {
      setLoading(false)
      return
    }
    try {
      setEntries(await fetchAuditLog({ limit: AUDIT_LOG_LIMIT }))
    } catch (err) {
      setError(`${t('admin.auditLogLoadFailed')} — ${err?.message || err?.code || 'failed'}`)
      setEntries([])
    }
    setLoading(false)
  }, [t])

  // Mount load: every setState here runs in the .then continuation,
  // never synchronously in the effect body.
  useEffect(() => {
    if (!supabase) return undefined
    let cancelled = false
    void fetchAuditLog({ limit: AUDIT_LOG_LIMIT })
      .then((rows) => {
        if (!cancelled) setEntries(rows)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(`${t('admin.auditLogLoadFailed')} — ${err?.message || err?.code || 'failed'}`)
          setEntries([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [t])

  const formatWhen = (iso) => {
    try {
      return new Date(iso).toLocaleString(lang, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    } catch {
      return iso || '—'
    }
  }

  return (
    <div className="admin-page">
      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">{t('admin.auditLog')}</h1>
          <p className="admin-subtitle">{t('admin.auditLogNote')}</p>
        </div>
        <button
          type="button"
          className="admin-btn"
          onClick={() => void load()}
          disabled={loading}
        >
          {t('admin.refresh')}
        </button>
      </div>

      {shownError && (
        <div className="admin-notice admin-notice-warn" role="alert" aria-live="polite">
          {shownError}
          <button
            type="button"
            className="admin-btn admin-btn-small"
            onClick={() => void load()}
            style={{ marginLeft: 12 }}
          >
            {t('admin.fallbackRetry')}
          </button>
        </div>
      )}

      {loading ? (
        <div className="admin-table-wrap" aria-busy="true" aria-label={t('common.loading')}>
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">{t('admin.auditActor')}</th>
                <th scope="col">{t('admin.auditAction')}</th>
                <th scope="col">{t('admin.auditEntity')}</th>
                <th scope="col">{t('admin.auditDetails')}</th>
                <th scope="col">{t('admin.auditWhen')}</th>
              </tr>
            </thead>
            <tbody>
              {[0, 1, 2].map((i) => (
                <tr key={i} className="dash-skeleton-row">
                  <td><span className="dash-skeleton-bar" /></td>
                  <td><span className="dash-skeleton-bar" /></td>
                  <td><span className="dash-skeleton-bar" /></td>
                  <td><span className="dash-skeleton-bar" /></td>
                  <td><span className="dash-skeleton-bar" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : entries.length === 0 && !shownError ? (
        <p className="admin-muted">{t('admin.noAuditEntries')}</p>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">{t('admin.auditActor')}</th>
                <th scope="col">{t('admin.auditAction')}</th>
                <th scope="col">{t('admin.auditEntity')}</th>
                <th scope="col">{t('admin.auditDetails')}</th>
                <th scope="col">{t('admin.auditWhen')}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td data-label={t('admin.auditActor')}>
                    <span className="admin-cell-main">{entry.actor_email || entry.actor_id || '—'}</span>
                  </td>
                  <td data-label={t('admin.auditAction')}>{entry.action}</td>
                  <td data-label={t('admin.auditEntity')}>
                    {entry.entity}
                    {entry.entity_id ? ` · ${String(entry.entity_id).slice(0, 8)}` : ''}
                  </td>
                  <td data-label={t('admin.auditDetails')}>{formatAuditDetails(entry.details)}</td>
                  <td data-label={t('admin.auditWhen')}>{formatWhen(entry.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// Admin redesign — shared components: persistent status strip.
//
// Self-contained: subscribes to the admin-role warning, reads the
// catalog source, and runs the storage probe once on mount. Red
// (admin-status-strip--bad) whenever anything is wrong. When the
// admin role is missing, a "How to fix" button opens a panel with
// the exact SQL for the Supabase SQL editor, with the signed-in
// user's UID already filled in.
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase.js'
import { captureHeartbeat } from '../../lib/posthog.js'
import { getAdminRoleWarning, onAdminRoleWarning } from '../../lib/supabaseAdmin.js'
import { getCatalogSource, isCatalogSourceSettled, onCatalogSourceChange } from '../../lib/supabaseCatalog.js'
import { useAuth } from '../../lib/auth.jsx'
import { useI18n } from '../../lib/i18n.js'
import { getHealthSnapshot, checkStorageHealth, checkDatabaseHealth, checkEdgeFunctionHealth, checkRedisHealth, checkAuthHealth } from '../lib/adminHealth.js'
import { getMonitoringStatus } from '../../lib/monitoring.js'
import { getAnalyticsStatus } from '../../lib/analytics.js'
import './status-strip.css'

export default function StatusStrip() {
  const { t } = useI18n()
  const { user } = useAuth()
  const [roleWarning, setRoleWarning] = useState(() => getAdminRoleWarning())
  // 28 Nov 2026: the data source starts 'unknown' (no fetch settled
  // yet), NOT 'fallback' — the old boot value is what made the strip
  // flash "Fallback demo data" on every cold load until the storage
  // probe settled. While unknown the strip shows a neutral
  // "Checking…" instead. The strip subscribes to the source so it
  // flips the moment the first fetch settles, instead of waiting
  // for the storage probe.
  const [catalogSource, setCatalogSource] = useState(() =>
    isCatalogSourceSettled() ? getCatalogSource() : 'unknown',
  )
  const [storage, setStorage] = useState('unknown')
  // Item #4 (/healthz-style probes): DB + audio-signing Edge Function,
  // same honest loading/ok/fail states as the storage probe.
  const [database, setDatabase] = useState('unknown')
  const [edgeFunction, setEdgeFunction] = useState('unknown')
  const [redis, setRedis] = useState('unknown')
  const [auth, setAuth] = useState('unknown')
  const [lastCheckedAt, setLastCheckedAt] = useState(null)
  const [fixOpen, setFixOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef(null)

  useEffect(() => onAdminRoleWarning(setRoleWarning), [])

  useEffect(() => onCatalogSourceChange(setCatalogSource), [])

  // One storage probe on mount; the catalog source is re-read when
  // the probe settles (the page's queries have usually settled by
  // then) so the strip does not stay stuck on the boot-time value.
  // The DB + Edge Function probes run alongside it (same pattern:
  // best-effort, a failure leaves the item on 'unknown').
  // Heartbeat: probe every component on mount, then every 60s.
  // Fail = red, stale (>2 min without a completed round) = warning.
  // Redis probe = 1 command/min while admin is open (450K guard safe).
  useEffect(() => {
    let cancelled = false
    const probe = () => {
      checkStorageHealth(supabase).then((status) => {
        if (cancelled) return
        setStorage(status)
        setCatalogSource(getCatalogSource())
      }).catch(() => { if (!cancelled) setStorage('unknown') })
      checkDatabaseHealth(supabase).then((s2) => { if (!cancelled) setDatabase(s2) }).catch(() => { if (!cancelled) setDatabase('unknown') })
      checkEdgeFunctionHealth().then((s2) => { if (!cancelled) setEdgeFunction(s2) }).catch(() => { if (!cancelled) setEdgeFunction('unknown') })
      checkRedisHealth().then((s2) => { if (!cancelled) setRedis(s2) }).catch(() => { if (!cancelled) setRedis('unknown') })
      checkAuthHealth(supabase).then((s2) => { if (!cancelled) setAuth(s2) }).catch(() => { if (!cancelled) setAuth('unknown') })
      if (!cancelled) setLastCheckedAt(Date.now())
    }
    probe()
    const id = setInterval(probe, 60000)
    return () => { cancelled = true; clearInterval(id) }
  }, [])

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current)
    },
    [],
  )

  const snapshot = getHealthSnapshot({
    catalogSource, roleWarning, storage, database, edgeFunction, redis, auth,
    sentry: getMonitoringStatus().enabled ? 'ok' : 'unknown',
    posthog: getAnalyticsStatus(),
    lastCheckedAt,
  })
  // Heartbeat -> PostHog (16 Dec 2026): state-change/fail/sampled-ok
  // only (throttle inside captureHeartbeat), statuses only, no PII.
  const heartbeatKey = [snapshot.dataSource.status, snapshot.storage.status, snapshot.database.status, snapshot.edgeFunction.status, snapshot.redis.status, snapshot.auth.status, snapshot.sentry.status, snapshot.posthog.status].join('|')
  useEffect(() => {
    if (heartbeatKey.includes('unknown') && !heartbeatKey.includes('fail')) return
    captureHeartbeat({
      catalog: snapshot.dataSource.status,
      storage: snapshot.storage.status,
      database: snapshot.database.status,
      edge: snapshot.edgeFunction.status,
      redis: snapshot.redis.status,
      auth: snapshot.auth.status,
      sentry: snapshot.sentry.status,
      posthog: snapshot.posthog.status,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heartbeatKey])

  const isBad =
    snapshot.dataSource.status === 'error' ||
    snapshot.role.status === 'missing' ||
    snapshot.storage.status === 'fail' ||
    snapshot.database.status === 'fail' ||
    snapshot.edgeFunction.status === 'fail' ||
    snapshot.redis.status === 'fail' ||
    snapshot.auth.status === 'fail'

  const uid = user?.id || '<your-user-id>'
  const sql =
    `insert into public.user_roles (user_id, role) values ('${uid}', 'admin') ` +
    `on conflict (user_id) do update set role = 'admin';`

  const copySql = async () => {
    let done = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(sql)
        done = true
      }
    } catch {
      done = false
    }
    if (!done) {
      // Clipboard API unavailable (or denied) — legacy fallback.
      try {
        const textarea = document.createElement('textarea')
        textarea.value = sql
        textarea.style.position = 'fixed'
        textarea.style.opacity = '0'
        document.body.appendChild(textarea)
        textarea.select()
        done = document.execCommand('copy')
        document.body.removeChild(textarea)
      } catch {
        done = false
      }
    }
    if (done) {
      setCopied(true)
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000)
    }
  }

  const storageLabelKey =
    snapshot.storage.status === 'ok'
      ? 'admin.statusStorageOk'
      : snapshot.storage.status === 'fail'
        ? 'admin.statusStorageFail'
        : 'admin.statusStorageUnknown'

  const databaseLabelKey =
    snapshot.database.status === 'ok'
      ? 'admin.statusDatabaseOk'
      : snapshot.database.status === 'fail'
        ? 'admin.statusDatabaseFail'
        : 'admin.statusDatabaseUnknown'

  const edgeFunctionLabelKey =
    snapshot.edgeFunction.status === 'ok'
      ? 'admin.statusEdgeOk'
      : snapshot.edgeFunction.status === 'fail'
        ? 'admin.statusEdgeFail'
        : 'admin.statusEdgeUnknown'

  return (
    <section
      className={`admin-status-strip${isBad ? ' admin-status-strip--bad' : ''}`}
      aria-label={t('admin.statusDataSource')}
    >
      <ul className="admin-status-strip__items">
        <li className="admin-status-strip__item">
          <span className="admin-status-strip__label">{t('admin.statusDataSource')}</span>
          <span
            className={`admin-status-strip__value admin-status-strip__value--${snapshot.dataSource.status}`}
          >
            {t(snapshot.dataSource.labelKey)}
          </span>
        </li>
        <li className="admin-status-strip__item">
          <span
            className={`admin-status-strip__value admin-status-strip__value--${snapshot.role.status}`}
          >
            {snapshot.role.status === 'missing'
              ? t('admin.statusRoleMissing')
              : snapshot.role.status === 'unknown'
                ? t('admin.statusRoleUnknown')
                : t('admin.statusRoleOk')}
          </span>
        </li>
        <li className="admin-status-strip__item">
          <span
            className={`admin-status-strip__value admin-status-strip__value--${snapshot.storage.status}`}
          >
            {t(storageLabelKey)}
          </span>
        </li>
        <li className="admin-status-strip__item">
          <span
            className={`admin-status-strip__value admin-status-strip__value--${snapshot.database.status}`}
          >
            {t(databaseLabelKey)}
          </span>
        </li>
        <li className="admin-status-strip__item">
          <span
            className={`admin-status-strip__value admin-status-strip__value--${snapshot.edgeFunction.status}`}
          >
            {t(edgeFunctionLabelKey)}
          </span>
        </li>
        {[
          ['redis', 'admin.statusRedis'],
          ['auth', 'admin.statusAuth'],
          ['sentry', 'admin.statusSentry'],
          ['posthog', 'admin.statusPosthog'],
        ].map(([key, label]) => (
          <li key={key} className="admin-status-strip__item">
            <span className={`admin-status-strip__value admin-status-strip__value--${snapshot[key].status}`}>
              {t(`${label}${snapshot[key].status === 'ok' ? 'Ok' : snapshot[key].status === 'fail' ? 'Fail' : snapshot[key].status === 'off' ? 'Off' : 'Unknown'}`)}
            </span>
          </li>
        ))}
        <li className="admin-status-strip__item">
          <span className={`admin-status-strip__value admin-status-strip__value--${snapshot.stale ? 'unknown' : 'ok'}`}>
            {t('admin.statusLastChecked')}{' '}
            {snapshot.lastCheckedAt ? new Date(snapshot.lastCheckedAt).toLocaleTimeString() : '—'}
            {snapshot.stale ? ` (${t('admin.statusStale')})` : ''}
          </span>
        </li>
      </ul>
      {snapshot.role.status === 'missing' && (
        <div className="admin-status-strip__fix">
          <button
            type="button"
            className="admin-status-strip__fix-button"
            aria-expanded={fixOpen}
            aria-controls="admin-status-fix-panel"
            onClick={() => setFixOpen((value) => !value)}
          >
            {t('admin.statusHowToFix')}
          </button>
          {fixOpen && (
            <div id="admin-status-fix-panel" className="admin-status-strip__fix-panel">
              <pre className="admin-status-strip__sql">
                <code>{sql}</code>
              </pre>
              <button
                type="button"
                className="admin-status-strip__copy"
                onClick={copySql}
              >
                {copied ? t('admin.statusCopied') : t('admin.statusCopySql')}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

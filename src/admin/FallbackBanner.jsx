// Admin error banner — the admin pages show an honest error when
// the Supabase reads fail, never demo data.
//
// Why this shape: the catalog hooks (supabaseCatalog.js) throw on
// read failure, and the admin pages render their own error states —
// but the Dashboard and list pages share this banner so the failure
// is visible at the top with the REAL error (code + message), not a
// guess. The only signal the read layer exposes is
// getCatalogSource() ('supabase' | 'error' | 'unknown'). Once the
// page's queries have settled with an error, this banner reads it;
// when it says 'error' it runs one tiny probe query of its own so
// the banner can show the REAL error. Retry re-runs the page's
// queries (via onRetry) and re-probes.
import { useEffect, useState } from 'react'
import { supabase, isSupabaseConfigured } from '../lib/supabase.js'
import { getCatalogSource } from '../lib/supabaseCatalog.js'
import { useI18n } from '../lib/i18n.js'

export default function FallbackBanner({ loading, onRetry }) {
  const { t } = useI18n()
  // The probe result is versioned: the render only uses a result
  // from the CURRENT probe run, so a stale result never flashes
  // while the next probe is in flight — no setState reset in the
  // effect is needed. null = no probe result yet for this version.
  const [probe, setProbe] = useState(null) // null | { version, ok, error? }
  const [probeVersion, setProbeVersion] = useState(0)

  const showBanner = !loading && getCatalogSource() === 'error'
  // "Not configured" is derived during render, not probed: with no
  // Supabase client there is nothing to probe.
  const notConfigured = !isSupabaseConfigured || !supabase

  useEffect(() => {
    if (!showBanner || notConfigured) return undefined
    let cancelled = false
    const version = probeVersion
    supabase
      .from('tracks')
      .select('id')
      .limit(1)
      .then(
        ({ error }) => {
          if (!cancelled) {
            setProbe(error ? { version, ok: false, error } : { version, ok: true })
          }
        },
        (err) => {
          if (!cancelled) setProbe({ version, ok: false, error: err })
        },
      )
    return () => {
      cancelled = true
    }
  }, [showBanner, probeVersion, notConfigured])

  if (!showBanner) return null

  const currentProbe = probe?.version === probeVersion ? probe : null
  let message = t('admin.fallbackEmpty')
  if (notConfigured) {
    message = t('admin.fallbackNotConfigured')
  } else if (currentProbe?.error) {
    // SECURITY FIX (review): show only the error CODE, never raw DB text.
    const detail = currentProbe.error.code || 'error'
    message = `${t('admin.fallbackBanner')} — ${detail}`
  } else if (currentProbe && !currentProbe.ok) {
    message = t('admin.fallbackBanner')
  }

  const handleRetry = () => {
    if (onRetry) onRetry()
    setProbeVersion((v) => v + 1)
  }

  return (
    <div className="admin-notice admin-notice-warn" role="alert" aria-live="polite">
      {message}
      {currentProbe !== null && (
        <button
          type="button"
          className="admin-btn admin-btn-small"
          onClick={handleRetry}
          style={{ marginLeft: 12 }}
        >
          {t('admin.fallbackRetry')}
        </button>
      )}
    </div>
  )
}

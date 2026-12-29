import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/fonts.css'
import './styles/boot-guard.css'
import './styles/theme.css'
import './player/player.css'
// v1.2.19 speed: admin.css is imported by AdminLayout (lazy chunk),
// not here — guests never download admin styles on first paint.
import App from './App.jsx'
import { getRedisGuardStatus } from './lib/redisGuard.js'
import { getCatalogSource } from './lib/supabaseCatalog.js'
import { installErrorHooks, getErrors } from './lib/errors.js'
import { initMonitoring, getMonitoringStatus } from './lib/monitoring.js'
import { initPostHog } from './lib/posthog.js'

// S11 observability: install the global error hooks once (window.onerror
// + unhandledrejection -> in-memory ring buffer, nothing leaves the
// device). window.nandhaErrors is the live buffer; getErrors() is the
// same list for code (smoke tests / debugging).
installErrorHooks()
// Gap-fix gate: stale shell referencing deleted lazy chunks after a
// deploy -> one reload to fetch the fresh shell, never a reload loop.
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    try {
      if (!sessionStorage.getItem('nm:chunk-reload')) {
        sessionStorage.setItem('nm:chunk-reload', '1')
        event.preventDefault()
        window.location.reload()
      }
    } catch { /* ignore */ }
  })
}
// Sentry (item #4): inert with no VITE_SENTRY_DSN — init never throws
// and never blocks boot. v1.2.17 speed: the SDK chunk (~155 KB gz,
// measured) loads only after window load + idle so it never competes
// with first paint/LCP; errors before then still land in the ring
// buffer (installErrorHooks above).
function scheduleMonitoring() {
  const start = () => { void initMonitoring() }
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(start, { timeout: 3000 })
  } else {
    setTimeout(start, 1500)
  }
}
if (typeof window !== 'undefined') {
  if (document.readyState === 'complete') scheduleMonitoring()
  else window.addEventListener('load', scheduleMonitoring, { once: true })
}
if (typeof window !== 'undefined') {
  window.nandhaMonitoring = { getStatus: getMonitoringStatus }
}
if (typeof window !== 'undefined') {
  window.nandhaErrors = window.nandhaErrors || []
  window.nandhaErrorLog = { getErrors }
}

// PostHog: inert without VITE_POSTHOG_* keys; starts only after the
// visitor accepts the consent banner (see src/lib/posthog.js).
initPostHog()

// Read-only diagnostics (no writes): window.nandhaRedisGuard.getStatus()
// reports the free-tier guard state for the smoke tests / debugging.
if (typeof window !== 'undefined') {
  window.nandhaRedisGuard = { getStatus: getRedisGuardStatus }
  // B1: which source served the catalog ('supabase' | 'error' | 'unknown').
  window.nandhaCatalog = { getSource: getCatalogSource }
}

// v1.2.17 SEO prerender (edge middleware): visible DB-true content in
// the raw HTML for crawlers/no-JS. Remove it synchronously before
// React mounts so users see only the app (no duplicate content).
document.getElementById('seo-prerender')?.remove()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

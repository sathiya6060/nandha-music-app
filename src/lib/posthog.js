// PostHog (posthog-js) init point. Call sites reach the client with:
//   import { posthog } from '../lib/posthog.js'
// and guard with `posthog.__loaded` (or call through optional helpers)
// because the SDK only starts once the visitor accepts the consent
// banner (src/lib/consent.js) and the env keys are configured.
//
// Config (see .env.example):
//   VITE_POSTHOG_PROJECT_TOKEN  public phc_ project token
//   VITE_POSTHOG_HOST           e.g. https://eu.i.posthog.com
import posthog from 'posthog-js'
import { CONSENT_CHANGED_EVENT, getConsent } from './consent.js'
import { reportError } from './monitoring.js'

export { posthog }

function missing(name) {
  const message = `${name} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${name} is configured`
  // Fail loudly in development only; production stays a silent no-op.
  if (import.meta.env.DEV) reportError(new Error(message))
}

function hasAccepted() {
  return getConsent()?.choice === 'accepted'
}

// Identity is owned by the auth state (AppShell in App.jsx calls
// identifyUser / resetUser on sign-in / sign-out). The SDK only starts
// after consent, so the latest identity is remembered here and applied
// as soon as the SDK is running.
let currentIdentity = null
let appliedKey = null
let resetPending = false

function applyIdentity() {
  try {
    if (!posthog.__loaded || posthog.has_opted_out_capturing()) return
    if (currentIdentity) {
      if (appliedKey !== currentIdentity.key) {
        posthog.identify(currentIdentity.id, currentIdentity.properties)
        appliedKey = currentIdentity.key
      }
      resetPending = false
    } else if (resetPending) {
      posthog.reset()
      appliedKey = null
      resetPending = false
    }
  } catch {
    /* analytics must never break the app */
  }
}

/**
 * Identify the signed-in user. `user.id` is the Supabase auth uuid (the
 * stable key); email and role go on the person, never on events.
 */
export function identifyUser(user, role) {
  const id = user?.id ? String(user.id) : ''
  if (!id) return
  const properties = { role: role || 'listener' }
  if (user.email) properties.email = user.email
  currentIdentity = { id, properties, key: `${id}|${properties.email || ''}|${properties.role}` }
  applyIdentity()
}

/**
 * Capture a product event. A no-op until the SDK is running (consent
 * accepted and env keys set), and never throws. Properties must be
 * non-PII scalars; user details go on the person via identifyUser.
 */
export function captureEvent(event, properties) {
  try {
    if (!posthog.__loaded || posthog.has_opted_out_capturing()) return
    posthog.capture(event, properties)
  } catch {
    /* analytics must never break the app */
  }
}

/**
 * Send a purpose-written structured log line to PostHog Logs. Only lines
 * emitted through this helper are exported (console output is NOT
 * forwarded). A no-op until the SDK is running; never throws. Attributes
 * must be non-PII scalars (no emails, names, tokens or user content).
 * Levels: trace | debug | info | warn | error | fatal.
 */
export function logEvent(level, message, attributes) {
  try {
    if (!posthog.__loaded || posthog.has_opted_out_capturing()) return
    posthog.logger?.[level]?.(message, attributes)
  } catch {
    /* analytics must never break the app */
  }
}

/** Sign-out: forget the identity so the next visitor starts clean. */
export function resetUser() {
  currentIdentity = null
  resetPending = true
  applyIdentity()
}

function startOrStop(token, host) {
  try {
    if (hasAccepted()) {
      if (!posthog.__loaded) {
        // capture_exceptions wraps window.onerror / onunhandledrejection so
        // uncaught errors reach PostHog error tracking as $exception events.
        posthog.init(token, {
          api_host: host,
          defaults: '2025-05-24',
          capture_exceptions: true,
          // Identifies this app in PostHog Logs (OTel resource attributes).
          // captureConsoleLogs stays off: only logEvent() lines are exported.
          logs: {
            serviceName: 'nandha-music-app-web',
            environment: import.meta.env.MODE,
          },
        })
        logEvent('info', 'app session started', { surface: 'web' })
      } else if (posthog.has_opted_out_capturing()) {
        posthog.opt_in_capturing()
      }
      applyIdentity()
    } else if (posthog.__loaded && !posthog.has_opted_out_capturing()) {
      // Consent withdrawn at runtime (Settings -> change cookie choices).
      posthog.opt_out_capturing()
    }
  } catch {
    /* analytics must never break the app */
  }
}

/**
 * Initialise PostHog once. Safe to call with no configuration (no-op),
 * and re-evaluates whenever the consent record changes.
 */
export function initPostHog() {
  if (typeof window === 'undefined') return
  const token = String(import.meta.env.VITE_POSTHOG_PROJECT_TOKEN || '').trim()
  const host = String(import.meta.env.VITE_POSTHOG_HOST || '').trim()
  if (!token) return missing('VITE_POSTHOG_PROJECT_TOKEN')
  if (!host) return missing('VITE_POSTHOG_HOST')
  startOrStop(token, host)
  window.addEventListener(CONSENT_CHANGED_EVENT, () => startOrStop(token, host))
}

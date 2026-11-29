// Nandha Music — error + performance monitoring (Sentry, item #4).
//
// Free-tier Sentry (Developer plan, no card — see docs/monitoring.md).
// The SDK is loaded ONLY when VITE_SENTRY_DSN is set: with no DSN the
// app works exactly as today — errors still land in the in-memory ring
// buffer (src/lib/errors.js, window.nandhaErrors) and nothing leaves
// the device. The DSN itself is provisioned in the morning; until
// then this module is inert by design.
//
// Rules:
// - initMonitoring() never throws and never blocks boot: a bad DSN, a
//   blocked network, or a failed SDK import leaves monitoring off.
// - release is the version.json buildId — the same id App.jsx already
//   compares against the live /version.json (scripts/write-version.mjs
//   writes it on every build). It is resolved even with no DSN, so the
//   admin/status diagnostics can always read the running build.
// - No PII ever leaves the device: beforeSend runs scrubSentryEvent
//   over every event (emails, JWTs, Supabase keys, Bearer tokens,
//   passwords, auth/cookie headers, URL query strings). sendDefaultPii
//   is false and session replay is off (replaysSessionSampleRate 0).
// - Performance sampling is 0.1 (10% of transactions) to stay inside
//   the free tier's 10k performance units/month on a small app.
// - reportError() is the single reporting choke point: it ALWAYS
//   records to the local ring buffer (existing behaviour) and, when
//   Sentry is initialised, captures to Sentry with source/table/op
//   tags. Callers never call Sentry directly.
import { recordError } from './errors.js'

/** Fraction of transactions sent to Sentry performance monitoring. */
export const SENTRY_TRACES_SAMPLE_RATE = 0.1

let monitoringEnabled = false
let monitoringRelease = 'unknown'
let sentryModule = null

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested in src/lib/__tests__/monitoring.test.js)
// ---------------------------------------------------------------------------

/** Normalise a build id to a Sentry release. Empty/missing -> 'unknown'. */
export function getRelease(buildId) {
  const id = typeof buildId === 'string' ? buildId.trim() : ''
  return id === '' ? 'unknown' : id
}

/** True only when a non-empty DSN string is configured. */
export function isMonitoringEnabled(dsn) {
  return typeof dsn === 'string' && dsn.trim() !== ''
}

// PII / secret patterns scrubbed from every string in an event.
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g
const SUPABASE_KEY_RE = /\bsbp_[A-Za-z0-9]{20,}\b/g
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/-]{8,}/gi

function scrubString(value) {
  return value
    .replace(EMAIL_RE, '[email]')
    .replace(JWT_RE, '[token]')
    .replace(SUPABASE_KEY_RE, '[token]')
    .replace(BEARER_RE, 'Bearer [token]')
}

// Object keys whose value is always a secret, whatever it contains.
// Matched on the lowercased key containing one of these fragments
// ('author' does not match — 'authorization' is listed in full).
const SENSITIVE_KEY_FRAGMENTS = [
  'password',
  'passwd',
  'secret',
  'token',
  'api_key',
  'apikey',
  'authorization',
  'cookie',
  'session',
  'private_key',
  'client_secret',
  'access_key',
]

function isSensitiveKey(key) {
  const lower = String(key).toLowerCase()
  return SENSITIVE_KEY_FRAGMENTS.some((fragment) => lower.includes(fragment))
}

/** Recursively scrub a value. Never mutates the input; depth-capped.
 *  The cap is 10: a real Sentry event nests ~7 deep (event ->
 *  exception -> values[] -> stacktrace -> frames[] -> frame), so a
 *  lower cap would truncate legitimate frames to '[truncated]'. */
function scrubValue(value, depth = 0) {
  if (typeof value === 'string') return scrubString(value)
  if (Array.isArray(value)) {
    if (depth >= 10) return ['[truncated]']
    return value.map((item) => {
      try {
        return scrubValue(item, depth + 1)
      } catch {
        return '[unreadable]'
      }
    })
  }
  if (value && typeof value === 'object') {
    if (depth >= 10) return '[truncated]'
    const out = {}
    for (const [key, item] of Object.entries(value)) {
      try {
        out[key] = isSensitiveKey(key) ? '[redacted]' : scrubValue(item, depth + 1)
      } catch {
        out[key] = '[unreadable]'
      }
    }
    return out
  }
  return value
}

function stripUrlQuery(url) {
  if (typeof url !== 'string') return url
  return url.split('?')[0].split('#')[0]
}

/**
 * Sentry beforeSend: return a scrubbed copy of the event.
 * - Every string is swept for emails / JWTs / Supabase keys / Bearer
 *   tokens; every sensitive-named field is replaced with '[redacted]'.
 * - Request URLs lose their query string + hash (tokens hide there).
 * - event.user keeps only `id` (a UUID, not PII) — email, username
 *   and ip_address are dropped. We never call setUser, so this is
 *   defensive only.
 * The input event is never mutated.
 */
export function scrubSentryEvent(event) {
  if (!event || typeof event !== 'object') return event
  const scrubbed = scrubValue(event)
  if (scrubbed.request && typeof scrubbed.request === 'object') {
    scrubbed.request = {
      ...scrubbed.request,
      url: stripUrlQuery(scrubbed.request.url),
    }
  }
  // Stack frames carry file URLs — a signed URL with a token in the
  // query would survive the generic string sweep, so strip queries
  // from frame filenames explicitly.
  for (const value of scrubbed.exception?.values ?? []) {
    for (const frame of value?.stacktrace?.frames ?? []) {
      if (typeof frame?.filename === 'string') frame.filename = stripUrlQuery(frame.filename)
      if (typeof frame?.abs_path === 'string') frame.abs_path = stripUrlQuery(frame.abs_path)
    }
  }
  if (scrubbed.user && typeof scrubbed.user === 'object') {
    scrubbed.user = scrubbed.user.id ? { id: scrubbed.user.id } : undefined
  }
  return scrubbed
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

/** { enabled, release } — read-only diagnostic (window.nandhaMonitoring). */
export function getMonitoringStatus() {
  return { enabled: monitoringEnabled, release: monitoringRelease }
}

/**
 * Initialise Sentry when a DSN is configured; otherwise stay off.
 *
 * @param {object} [overrides] — test/override hooks only.
 * @param {string} [overrides.dsn] — DSN to use instead of VITE_SENTRY_DSN.
 * @param {string} [overrides.release] — build id instead of version.json.
 * @param {object} [overrides.sentryModule] — fake @sentry/react (tests).
 * @returns {Promise<{enabled: boolean, release: string}>}
 *
 * The @sentry/react import is dynamic so the SDK chunk is only
 * downloaded when a DSN is set; the version.json import is dynamic
 * too, so unit tests (which run before any build writes
 * src/version.json) do not fail resolving it.
 */
export async function initMonitoring(overrides = {}) {
  const env = import.meta.env ?? {}
  const dsn =
    overrides.dsn ??
    (typeof env.VITE_SENTRY_DSN === 'string' ? env.VITE_SENTRY_DSN : '')

  // The release is resolved even with no DSN, so diagnostics and the
  // e2e smoke can always read the running build id.
  let buildId = overrides.release
  if (!buildId) {
    try {
      const mod = await import('../version.json')
      buildId = mod?.default?.buildId || mod?.buildId || ''
    } catch {
      buildId = ''
    }
  }
  monitoringRelease = getRelease(buildId)

  if (!isMonitoringEnabled(dsn)) {
    monitoringEnabled = false
    sentryModule = null
    return getMonitoringStatus()
  }

  try {
    const mod = overrides.sentryModule ?? (await import('@sentry/react'))
    mod.init({
      dsn: dsn.trim(),
      release: monitoringRelease,
      environment: env.MODE === 'production' ? 'production' : 'development',
      tracesSampleRate: SENTRY_TRACES_SAMPLE_RATE,
      // Never send default PII; no session replay (privacy + free tier).
      sendDefaultPii: false,
      replaysSessionSampleRate: 0,
      beforeSend(event) {
        return scrubSentryEvent(event)
      },
    })
    sentryModule = mod
    monitoringEnabled = true
  } catch {
    // Monitoring is best-effort: a bad DSN, a blocked network, or a
    // failed SDK import must never break the app boot.
    monitoringEnabled = false
    sentryModule = null
  }
  return getMonitoringStatus()
}

/**
 * Report one error — the single reporting choke point.
 *
 * Always records to the local ring buffer (src/lib/errors.js), so
 * window.nandhaErrors keeps working with no DSN. When Sentry is
 * initialised, also captures to Sentry with source/table/op/kind
 * tags (low cardinality — never a user id, email, URL or message).
 * Never throws.
 *
 * @param {Error|unknown} error
 * @param {object} [context]
 * @param {string} [context.source='app'] — where the error came from.
 * @param {string} [context.table] — Supabase table (reads/writes).
 * @param {string} [context.op] — 'read' | 'write' | 'delete' | 'signed_url_mint'.
 * @param {string} [context.kind] — admin error kind (rls, network, ...).
 * @param {object} [context.extra] — any other non-PII extras.
 */
export function reportError(error, context = {}) {
  const { source = 'app', table = null, op = null, kind = null, ...extra } = context
  const tags = { source }
  if (table) tags.table = table
  if (op) tags.op = op
  if (kind) tags.kind = kind
  try {
    recordError(source, error, { ...tags, ...extra })
  } catch {
    /* recording must never throw */
  }
  if (!monitoringEnabled || !sentryModule) return
  try {
    const err = error instanceof Error ? error : new Error(String(error))
    sentryModule.captureException(err, { tags, extra })
  } catch {
    /* reporting must never throw */
  }
}

/**
 * Privacy-friendly product analytics (backlog item #5).
 *
 * Provider-agnostic, consent-gated, no-PII-by-design:
 *
 * - NOTHING is sent before the user accepts the consent banner
 *   (ConsentBanner.jsx records the choice; see recordConsent). The
 *   module is also a no-op when no provider is configured, so the app
 *   behaves exactly as today until a provider is wired up.
 * - NO third-party script is ever loaded. Events go to the provider's
 *   HTTP ingestion endpoint via fetch (keepalive), so there is no
 *   tracker script to leak data before consent.
 * - NO PII in any payload: props pass an allowlist, user ids and
 *   emails are never sent (they are dropped, not hashed — there is no
 *   legitimate use for them in product analytics), search queries are
 *   never sent (only the query LENGTH), playlist names are never sent.
 * - Failures are silent by design: a failed send must never break
 *   playback, sign-up, or any other main function.
 *
 * Config (see .env.example, docs/analytics.md):
 *   VITE_ANALYTICS_PROVIDER  plausible | umami | posthog (unset = off)
 *   VITE_ANALYTICS_URL       provider host, e.g. https://plausible.io
 *   VITE_ANALYTICS_DOMAIN    site domain (Plausible)
 *   VITE_ANALYTICS_KEY       PostHog API key / Umami website id
 */

export const CONSENT_KEY = 'nandha-consent'
export const CONSENT_RECORD_KEY = 'nandha-consent-record'

export const ANALYTICS_EVENTS = Object.freeze({
  PLAY_START: 'play_start',
  GATE_HIT: 'gate_hit',
  SIGNUP: 'signup',
  LIKE: 'like',
  PLAYLIST_CREATE: 'playlist_create',
  SEARCH_NO_RESULTS: 'search_no_results',
})

// Only these prop keys may leave the browser. Everything else —
// emails, user ids, names, query text, tokens — is dropped.
const ALLOWED_PROPS = new Set([
  'trackId',
  'genre',
  'source',
  'guest',
  'liked',
  'queryLength',
])

const SUPPORTED_PROVIDERS = new Set(['plausible', 'umami', 'posthog'])

function readStorage(key) {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
  } catch {
    return null
  }
}

function writeStorage(key, value) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value)
  } catch {
    /* storage unavailable — consent just won't persist */
  }
}

/**
 * True only when the user accepted the consent banner.
 *
 * The banner records via consent.js (item #15), which stores a
 * versioned JSON record { choice, timestamp, version } under this
 * same key — so accept that record as well as the legacy plain
 * 'accepted' string this module's own recordConsent() writes.
 * Without this, a versioned record would read as "no consent" and
 * no event would ever be sent.
 */
export function hasConsent() {
  const raw = readStorage(CONSENT_KEY)
  if (raw === 'accepted') return true
  if (!raw) return false
  try {
    const parsed = JSON.parse(raw)
    return parsed && parsed.choice === 'accepted'
  } catch {
    return false
  }
}

/**
 * Record the user's consent choice with a timestamp (item #15's
 * consent recording hooks into this same record). Writes both the
 * banner's plain key (back-compat) and the timestamped record.
 */
export function recordConsent(choice) {
  const value = choice === 'accepted' ? 'accepted' : 'declined'
  writeStorage(CONSENT_KEY, value)
  writeStorage(
    CONSENT_RECORD_KEY,
    JSON.stringify({ choice: value, at: new Date().toISOString() }),
  )
  return value
}

/** The timestamped consent record, or null when no choice was made. */
export function getConsentRecord() {
  const raw = readStorage(CONSENT_RECORD_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    if (parsed && (parsed.choice === 'accepted' || parsed.choice === 'declined')) return parsed
    return null
  } catch {
    return null
  }
}

function getConfig() {
  const env = (typeof import.meta !== 'undefined' && import.meta.env) || {}
  const provider = String(env.VITE_ANALYTICS_PROVIDER || '').trim().toLowerCase()
  const url = String(env.VITE_ANALYTICS_URL || '').trim().replace(/\/$/, '')
  return {
    provider: SUPPORTED_PROVIDERS.has(provider) ? provider : '',
    url,
    domain: String(env.VITE_ANALYTICS_DOMAIN || '').trim(),
    key: String(env.VITE_ANALYTICS_KEY || '').trim(),
  }
}

/** True when a supported provider is fully configured (consent not checked).
 * 16 Dec 2026: provider+url alone said "PostHog connected" while events
 * would fail without the key — the credential is part of configured. */
export function isAnalyticsConfigured() {
  const { provider, url, domain, key } = getConfig()
  // PR #115: the posthog-js SDK (src/lib/posthog.js) is the PostHog
  // sender now; its own env pair also counts as configured so the
  // admin heartbeat stays honest whichever pair the deploy sets.
  const env = (typeof import.meta !== 'undefined' && import.meta.env) || {}
  if (String(env.VITE_POSTHOG_PROJECT_TOKEN || '').trim() && String(env.VITE_POSTHOG_HOST || '').trim()) return true
  if (!provider || !url) return false
  if (provider === 'plausible') return Boolean(domain)
  return Boolean(key)
}

/** Admin heartbeat status: 'ok' configured, 'off' not configured.
 * Never 'unknown' — config is known at build time (16 Dec 2026 fix:
 * deploy workflow did not pass VITE_ANALYTICS_* so the strip showed
 * "PostHog unknown" forever with no way to tell why). */
export function getAnalyticsStatus() {
  return isAnalyticsConfigured() ? 'ok' : 'off'
}

/** True when events may actually be sent (consent + configured). */
export function isAnalyticsEnabled() {
  return hasConsent() && isAnalyticsConfigured()
}

/**
 * Strip a props object down to the allowlist. Drops unknown keys,
 * undefined/null values, email-like values, and over-long strings.
 * Never throws.
 */
export function sanitizeProps(props) {
  const clean = {}
  if (!props || typeof props !== 'object') return clean
  for (const [key, value] of Object.entries(props)) {
    if (!ALLOWED_PROPS.has(key)) continue
    if (value === undefined || value === null) continue
    if (typeof value === 'string') {
      if (value.includes('@')) continue // never send anything email-like
      if (value.length > 100) continue
      clean[key] = value
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      clean[key] = value
    }
    // objects/arrays/functions are dropped — flat scalars only
  }
  return clean
}

function buildPayload(provider, config, event, props) {
  const pageUrl =
    typeof window !== 'undefined' && window.location
      ? `${window.location.origin}${window.location.pathname}`
      : ''
  if (provider === 'plausible') {
    return {
      endpoint: `${config.url}/api/event`,
      body: { domain: config.domain, name: event, url: pageUrl, props },
    }
  }
  if (provider === 'umami') {
    return {
      endpoint: `${config.url}/api/send`,
      body: {
        type: 'event',
        payload: {
          website: config.key,
          hostname:
            typeof window !== 'undefined' && window.location
              ? window.location.hostname
              : '',
          url: pageUrl,
          name: event,
          data: props,
        },
      },
    }
  }
  // posthog
  return {
    endpoint: `${config.url}/capture/`,
    body: {
      api_key: config.key,
      event,
      distinct_id: 'anonymous',
      properties: { ...props, $lib: 'nandha-analytics' },
    },
  }
}

/**
 * Send one analytics event. No-op when the user has not consented or
 * no provider is configured. Never throws, never blocks the caller.
 */
export function track(event, props) {
  if (!event || typeof event !== 'string') return
  if (!hasConsent()) return
  const config = getConfig()
  if (!isAnalyticsConfigured()) return
  // PR #115: posthog-js (src/lib/posthog.js) sends PostHog events at
  // the same call sites — this fetch sender must not double-count
  // them. Plausible/Umami keep using this path unchanged.
  if (config.provider === 'posthog') return
  const clean = sanitizeProps(props)
  const { endpoint, body } = buildPayload(config.provider, config, event, clean)
  try {
    const send = fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
    })
    // Swallow network failures — analytics must never surface an error.
    // fetch() always returns a Promise, so never test it in a boolean
    // conditional (Sonar S6544); optional chaining guards a non-Promise
    // fetch stub without treating the Promise as a truthy value.
    send?.catch?.(() => {})
  } catch {
    /* fetch unavailable — analytics is best-effort only */
  }
}

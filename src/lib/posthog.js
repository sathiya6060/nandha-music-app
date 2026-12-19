// PostHog (posthog-js slim) — E2E monitoring: pageviews, masked
// autocapture, web vitals, product events, exceptions and logs.
//
// Why slim + lazy (16 Dec 2026, PR #115 fix): the wizard's static
// full-SDK import grew the index chunk 690 kB -> 1,013 kB and broke
// the bundle budget / fast-play rule. The slim bundle with only the
// Analytics + ErrorTracking + Logs extensions is dynamic-imported
// ONLY after the visitor accepts the consent banner, so guests and
// decliners never download it and first paint / click-to-play are
// untouched. Session replay is deliberately NOT included (privacy
// promise: no screen recording) and persistence is memory-only
// (no analytics cookie/localStorage, matching Cookies page copy).
// No identify(): events stay anonymous (no email, no account id),
// matching the Privacy page. The old fetch sender in analytics.js
// no longer sends PostHog events, so nothing is double-counted.
//
// Config (see .env.example):
//   VITE_POSTHOG_PROJECT_TOKEN  public phc_ project token
//   VITE_POSTHOG_HOST           e.g. https://eu.i.posthog.com
// Falls back to VITE_ANALYTICS_KEY / VITE_ANALYTICS_URL (the v1.2.32
// deploy secrets) so one secret wires both; unset = silent no-op.
import { CONSENT_CHANGED_EVENT, getConsent } from './consent.js'
import { version as appVersion } from '../../package.json'

let client = null
let loading = null
const queue = []
const QUEUE_MAX = 50

function hasAccepted() {
  return getConsent()?.choice === 'accepted'
}

function config() {
  const env = import.meta.env || {}
  return {
    token: String(env.VITE_POSTHOG_PROJECT_TOKEN || env.VITE_ANALYTICS_KEY || '').trim(),
    host: String(env.VITE_POSTHOG_HOST || env.VITE_ANALYTICS_URL || '').trim().replace(/\/$/, ''),
  }
}

/** True when a token + host are configured (consent not checked). */
export function isPostHogConfigured() {
  const { token, host } = config()
  return Boolean(token && host)
}

/**
 * Strip query strings / hashes from URL-like properties before any
 * event leaves the browser (preview tokens and search terms live in
 * query strings — they must never reach analytics). Exported for tests.
 */
export function sanitizeProperties(properties) {
  if (!properties || typeof properties !== 'object') return properties
  const clean = { ...properties }
  for (const key of ['$current_url', '$referrer', '$initial_referrer', '$pathname']) {
    const value = clean[key]
    if (typeof value === 'string') clean[key] = value.split(/[?#]/)[0]
  }
  return clean
}

function flushQueue() {
  while (queue.length && client?.__loaded) {
    const [kind, args] = queue.shift()
    try {
      if (kind === 'capture') client.capture(args[0], args[1])
      else if (kind === 'log') client.logger?.[args[0]]?.(args[1], args[2])
      else if (kind === 'exception') client.captureException(args[0], args[1])
    } catch {
      /* analytics must never break the app */
    }
  }
}

function enqueue(kind, args) {
  // Nothing is queued before consent — decliners send nothing, ever.
  if (!hasAccepted()) return
  if (client?.__loaded && !client.has_opted_out_capturing()) {
    queue.push([kind, args])
    flushQueue()
    return
  }
  if (queue.length < QUEUE_MAX) queue.push([kind, args])
  void start()
}

/** Capture a product event. No-op before consent; never throws. */
export function captureEvent(event, properties) {
  try {
    enqueue('capture', [event, properties])
  } catch {
    /* analytics must never break the app */
  }
}

/** Structured log line to PostHog Logs. No-op before consent. */
export function logEvent(level, message, attributes) {
  try {
    enqueue('log', [level, message, attributes])
  } catch {
    /* analytics must never break the app */
  }
}

/** Forward a caught error (ErrorBoundary) to error tracking. */
export function captureException(error, properties) {
  try {
    enqueue('exception', [error, properties])
  } catch {
    /* analytics must never break the app */
  }
}

async function start() {
  if (client?.__loaded) {
    try {
      if (hasAccepted() && client.has_opted_out_capturing()) client.opt_in_capturing()
      if (!hasAccepted() && !client.has_opted_out_capturing()) client.opt_out_capturing()
    } catch {
      /* ignore */
    }
    flushQueue()
    return
  }
  if (loading || !hasAccepted()) return
  // Automated browsers: PostHog drops bot-UA events and warns to console;
  // do not initialise at all (real users unaffected, console stays 0/0).
  if (typeof navigator !== 'undefined' && navigator.webdriver) return
  const { token, host } = config()
  if (!token || !host) return
  loading = (async () => {
    try {
      const { initPostHogSdk } = await import('./posthogSdk.js')
      // Consent may have been withdrawn while the chunk loaded.
      if (!hasAccepted()) return
      const posthog = initPostHogSdk(token, {
        api_host: host,
        defaults: '2025-05-24',
        autocapture: true,
        mask_all_text: true,
        mask_all_element_attributes: true,
        capture_pageview: 'history_change',
        capture_pageleave: true,
        capture_exceptions: true,
        disable_session_recording: true,
        disable_surveys: true,
        persistence: 'memory',
        respect_dnt: true,
        sanitize_properties: sanitizeProperties,
        logs: {
          serviceName: 'nandha-music-app-web',
          environment: import.meta.env.MODE,
        },
      })
      client = posthog
      // Deploy visibility without a workflow secret: every event
      // carries the app version, so a new deploy shows in PostHog
      // as soon as the first consented session loads it.
      try { posthog.register({ app_version: appVersion }) } catch { /* ignore */ }
      logEvent('info', 'app session started', { surface: 'web', app_version: appVersion })
      flushQueue()
    } catch {
      /* analytics must never break the app */
    } finally {
      loading = null
    }
  })()
  return loading
}

/**
 * Arm PostHog. Safe with no configuration (no-op); the SDK chunk is
 * fetched only once consent is accepted, and re-evaluated whenever
 * the consent record changes (accept starts it, withdraw opts out).
 */
export function initPostHog() {
  if (typeof window === 'undefined') return
  void start()
  window.addEventListener(CONSENT_CHANGED_EVENT, () => void start())
}

/**
 * API/Edge failure event (16 Dec 2026): service + HTTP status/code
 * ONLY — never a message, URL, token or user data. Throttled per
 * service+status (1/min) so an outage cannot blow the free tier.
 */
const apiErrorSeen = new Map()
export function captureApiError(service, status, code) {
  try {
    const key = `${service}:${status || code || 'unknown'}`
    const now = Date.now()
    if (now - (apiErrorSeen.get(key) || 0) < 60000) return
    apiErrorSeen.set(key, now)
    captureEvent('api_error', {
      service: String(service || 'unknown').slice(0, 40),
      status: Number.isFinite(status) ? status : null,
      code: code ? String(code).slice(0, 40) : null,
    })
    logEvent('error', `api_error ${key}`)
  } catch { /* analytics must never break the app */ }
}

/**
 * Track played (16 Dec 2026 fix): fires when playback actually
 * STARTS (audio 'play' event), once per track load — NOT after
 * 30 s listened. The 30 s rule is the DB play-count rule
 * (recordPlay); wiring track_played to it meant short plays,
 * pauses and next-taps never reached PostHog (live verify
 * 16 Dec 2026: play_timing arrived, track_played did not).
 * Track id + guest only, no PII.
 */
export function captureTrackPlayed(trackId, guest) {
  try {
    if (!trackId) return
    captureEvent('track_played', { trackId, guest: Boolean(guest) })
  } catch { /* analytics must never break the app */ }
}

/**
 * Click-to-play timing (16 Dec 2026): one event per play start,
 * slow flag at the owner's 1.5 s standard. Track id + guest only.
 */
export function capturePlayTiming(ms, { trackId, guest } = {}) {
  try {
    if (!Number.isFinite(ms) || ms < 0 || ms > 60000) return
    captureEvent('play_timing', {
      ms: Math.round(ms),
      slow: ms > 1500,
      trackId: trackId || null,
      guest: Boolean(guest),
    })
  } catch { /* analytics must never break the app */ }
}

/**
 * Heartbeat status (16 Dec 2026): admin-probe snapshot, sent ONLY on
 * state change or failure, plus a sampled ok (max 1 per 10 min) —
 * never every 60 s probe from every admin tab. Statuses only.
 */
let lastHeartbeatKey = ''
let lastHeartbeatOkAt = 0
export function captureHeartbeat(statuses) {
  try {
    if (!statuses || typeof statuses !== 'object') return
    const clean = {}
    for (const [k, v] of Object.entries(statuses)) {
      if (['ok', 'fail', 'unknown', 'off', 'live', 'error', 'loading', 'missing'].includes(v)) clean[k] = v
    }
    const key = JSON.stringify(clean)
    const anyFail = Object.values(clean).some((v) => v === 'fail' || v === 'error')
    const now = Date.now()
    if (key === lastHeartbeatKey && !anyFail && now - lastHeartbeatOkAt < 600000) return
    if (key === lastHeartbeatKey && anyFail && now - lastHeartbeatOkAt < 60000) return
    lastHeartbeatKey = key
    lastHeartbeatOkAt = now
    captureEvent('heartbeat_status', clean)
  } catch { /* analytics must never break the app */ }
}

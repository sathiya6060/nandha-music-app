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
      logEvent('info', 'app session started', { surface: 'web' })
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

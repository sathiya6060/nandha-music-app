// Anti-issue-loop live alert rules (22 Dec 2026).
// Pure decision logic for the three silent-failure alerts. The external
// firing side (PostHog/Sentry/Better Stack dashboard config) is owner-side
// and UNVERIFIED until a forced-failure alert is seen; this module is the
// tested threshold contract that config must match (docs/monitoring.md).
// Silence/fallback is degraded, never green.

export const HEARTBEAT_MAX_AGE_MS = 30 * 60 * 1000 // monitor cron is 15 min
export const PLAY_P95_BUDGET_MS = 1500

// Dead-man: no heartbeat (or a stale one) is an alert, not "unknown = ok".
export function heartbeatAlert(lastBeatAtMs, nowMs) {
  if (!Number.isFinite(lastBeatAtMs)) return { alert: true, reason: 'heartbeat-missing' }
  const age = nowMs - lastBeatAtMs
  if (age > HEARTBEAT_MAX_AGE_MS) return { alert: true, reason: 'heartbeat-stale', ageMs: age }
  return { alert: false, reason: 'heartbeat-fresh', ageMs: age }
}

// Redis fallback served the catalog: degraded, even though the page loaded.
export function fallbackAlert(fallbackServedCount) {
  if (!Number.isFinite(fallbackServedCount)) return { alert: true, reason: 'fallback-count-unknown' }
  if (fallbackServedCount > 0) return { alert: true, reason: 'redis-fallback-served', count: fallbackServedCount }
  return { alert: false, reason: 'redis-hit-path', count: 0 }
}

// Click-to-play p95 over budget alerts; too few samples is not a pass.
export function playP95Alert(samplesMs, minSamples = 20) {
  const samples = (samplesMs || []).filter(Number.isFinite).sort((a, b) => a - b)
  if (samples.length < minSamples) {
    return { alert: true, reason: 'play-samples-insufficient', count: samples.length }
  }
  const p95 = samples[Math.min(samples.length - 1, Math.ceil(0.95 * samples.length) - 1)]
  if (p95 > PLAY_P95_BUDGET_MS) return { alert: true, reason: 'play-p95-over-budget', p95Ms: p95 }
  return { alert: false, reason: 'play-p95-within-budget', p95Ms: p95 }
}

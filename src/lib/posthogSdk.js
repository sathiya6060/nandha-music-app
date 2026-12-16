// Lazy PostHog SDK chunk (PR #115 fix). This module is ONLY reached
// via dynamic import from posthog.js after consent is accepted, so
// the SDK never lands in the index chunk. Named imports here (not a
// namespace import in posthog.js) let the bundler tree-shake the
// extension bundles down to Analytics + ErrorTracking + Logs —
// session replay / surveys / feature flags stay out entirely.
import posthog from 'posthog-js/dist/module.slim'
import {
  AnalyticsExtensions,
  ErrorTrackingExtensions,
  LogsExtensions,
} from 'posthog-js/dist/extension-bundles'

export function initPostHogSdk(token, config) {
  posthog.init(token, {
    ...config,
    __extensionClasses: {
      ...AnalyticsExtensions,
      ...ErrorTrackingExtensions,
      ...LogsExtensions,
    },
  })
  return posthog
}

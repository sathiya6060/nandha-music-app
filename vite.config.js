import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { sentryVitePlugin } from '@sentry/vite-plugin'

// Sentry source-map upload (item #4) is gated on ALL THREE env vars
// — SENTRY_AUTH_TOKEN (CI secret), SENTRY_ORG, SENTRY_PROJECT
// (provisioned in the morning, see docs/monitoring.md). Local builds
// never need them: without the token the plugin is skipped AND no
// sourcemaps are emitted, so a local `vite build` behaves exactly as
// before. Uploaded maps are deleted from dist after upload — .map
// files must never be served publicly.
const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN
const sentryOrg = process.env.SENTRY_ORG
const sentryProject = process.env.SENTRY_PROJECT
const sentryUploadEnabled = Boolean(sentryAuthToken && sentryOrg && sentryProject)

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    ...(sentryUploadEnabled
      ? [
          sentryVitePlugin({
            org: sentryOrg,
            project: sentryProject,
            authToken: sentryAuthToken,
            sourcemaps: { filesToDeleteAfterUpload: ['**/*.map'] },
          }),
        ]
      : []),
  ],
  build: {
    sourcemap: sentryUploadEnabled,
  },
})

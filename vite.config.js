import { readFileSync } from 'node:fs'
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

// Permanent gate: source maps must carry the exact runtime release
// from version.json (`nandha-music@<commitSha>`), written by the
// prebuild step. A direct `vite build` without prebuild degrades to
// the plugin default instead of breaking the build.
let sentryRelease = null
try {
  const version = JSON.parse(
    readFileSync(new URL('./src/version.json', import.meta.url), 'utf8'),
  )
  sentryRelease = typeof version.release === 'string' ? version.release : null
} catch {
  sentryRelease = null
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(), { name: 'strip-bundle-comments', enforce: 'post', generateBundle(_o, bundle) { for (const c of Object.values(bundle)) if (c.type === 'chunk') c.code = c.code.replace(/\/\*![\s\S]*?\*\//g, '').replace(/\/\*\*[\s\S]*?@(?:license|preserve|copyright)[\s\S]*?\*\//g, '').replaceAll('/^' + String.fromCharCode(92, 47, 92, 47, 47), '/^[/][/]/') } }, { name: 'strip-html-comments', transformIndexHtml: (html) => { let out = html; for (;;) { const a = out.indexOf('<!--'); if (a < 0) break; const b = out.indexOf('-->', a + 4); if (b < 0) break; out = out.slice(0, a) + out.slice(b + 3) } for (;;) { const a = out.indexOf('/*'); if (a < 0) break; const b = out.indexOf('*/', a + 2); if (b < 0) break; out = out.slice(0, a) + out.slice(b + 2) } return out.split(String.fromCharCode(10)).filter((l) => !l.trim().startsWith('//')).join(String.fromCharCode(10)) } },
    ...(sentryUploadEnabled
      ? [
          sentryVitePlugin({
            org: sentryOrg,
            project: sentryProject,
            authToken: sentryAuthToken,
            ...(sentryRelease ? { release: { name: sentryRelease } } : {}),
            sourcemaps: { filesToDeleteAfterUpload: ['**/*.map'] },
          }),
        ]
      : []),
  ],
  esbuild: { legalComments: 'none' },  build: {
    sourcemap: true, // gap-fix gate: valid-source-maps (large JS must ship a map); Sentry plugin still deletes maps after upload when enabled
    // v1.2.35 Lighthouse legacy-JS (11 KiB Sentry chunk polyfills):
    // React 19 already needs a modern browser; es2022 drops legacy
    // transforms without dropping any supported user agent.
    target: 'es2022',
  },
})

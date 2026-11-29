// Playwright E2E config — Nandha Music (28 Nov 2026).
// Guest flows only (no auth): home, search, track page, navigation,
// admin redirect, mini player. Runs against `vite preview` (the
// production build) so CI tests what actually ships.
// No secrets: when Supabase env vars are absent the client is null
// and pages show their honest error state, never demo data
// (PR #18 removed the local-catalog fallback) — see e2e/mode.js,
// which detects the environment so backend-only tests skip in CI.
import { defineConfig } from '@playwright/test'

// Local VM egress: Chromium cannot use the shell's hatch egress proxy
// (CONNECT tunnels fail), so local runs route through the
// mobile-verify proxy on 127.0.0.1:18080 — start it first, then run
// with E2E_PROXY=http://127.0.0.1:18080. The proxy re-signs certs, so
// ignoreHTTPSErrors is on with it (test-only). CI has direct internet
// and no E2E_PROXY, so it runs proxy-free. Never set E2E_PROXY in CI.
const e2eProxy = process.env.E2E_PROXY || null
// E2E_PORT (default 4173): override when another preview server already
// holds 4173 (e.g. parallel local runs) — E2E_PORT=4174 npm run test:e2e.
// Visual baselines live in e2e/visual-baselines/ (not the Playwright
// default per-spec snapshot dir) so they are easy to review in a PR.
const e2ePort = Number(process.env.E2E_PORT || 4173)

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  // 60s ceiling (Playwright default is 30s): local runs go through the
  // dev egress proxy, where a cold feed can take ~30s; CI is fast, so
  // the ceiling is harmless there. detectMode's 30s race + goto must
  // fit inside it — keep them in sync.
  timeout: 60 * 1000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // One worker everywhere: the local VM has 1.5 shared CPUs and the
  // tests share one egress proxy — two workers contend and the feed
  // can exceed every wait. CI already ran with 1.
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  snapshotPathTemplate: '{testDir}/visual-baselines/{arg}{ext}',
  use: {
    baseURL: `http://localhost:${e2ePort}`,
    trace: 'on-first-retry',
    ...(e2eProxy
      ? {
          proxy: { server: e2eProxy, bypass: 'localhost,127.0.0.1' },
          ignoreHTTPSErrors: true,
        }
      : {}),
  },
  webServer: {
    command: `npm run preview -- --port ${e2ePort} --strictPort`,
    url: `http://localhost:${e2ePort}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120 * 1000,
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
})

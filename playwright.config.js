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
// with E2E_PROXY=http://127.0.0.1:18080. The proxy lives OUTSIDE the
// repo tree at ~/workspace/mobile-verify/proxy.js (backlog #16, 29 Nov
// 2026 — it is an unauthenticated local forward proxy and must never be
// committed; .gitignore guards it). The proxy re-signs certs, so
// ignoreHTTPSErrors is on with it (test-only). CI has direct internet
// and no E2E_PROXY, so it runs proxy-free. Never set E2E_PROXY in CI.
const e2eProxy = process.env.E2E_PROXY || null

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
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'on-first-retry',
    ...(e2eProxy
      ? {
          proxy: { server: e2eProxy, bypass: 'localhost,127.0.0.1' },
          ignoreHTTPSErrors: true,
        }
      : {}),
  },
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120 * 1000,
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
})

// Playwright E2E config — Nandha Music (29 Nov 2026, backlog item #8).
// Three projects, one per audience:
//  - guest: no sign-in (home, search, track page, navigation, admin
//    redirect, mini player, no-demo-data, redis-cache auth). Runs in CI
//    with no backend and no secrets.
//  - listener: signed-in listener (sign up, sign in, like, playlists).
//    Needs E2E_LISTENER_EMAIL / E2E_LISTENER_PASSWORD (CI secrets);
//    every test skips cleanly without them — see e2e/auth.js and
//    docs/staging.md §5.
//  - admin: signed-in admin (track/album/artist/playlist CRUD, user
//    role change). Needs E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD (+ the
//    listener pair for the role-change test); skips cleanly without.
// All three run on every PR (npm run test:e2e) and block merge on fail
// (see .github/workflows/ci.yml and docs/staging.md §9).
// Runs against `vite preview` (the production build) so CI tests what
// actually ships. Set PLAYWRIGHT_BASE_URL to run against a deployed
// preview instead (e.g. a staging preview) — the local server is then
// not started. No secrets: when Supabase env vars are absent the
// client is null and pages show their honest error state, never demo
// data (PR #18 removed the local-catalog fallback) — see e2e/mode.js,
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

// Staging / preview runs: point the suite at a deployed URL instead
// of the local preview build (docs/staging.md §8).
const externalBaseURL = process.env.PLAYWRIGHT_BASE_URL || null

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
    baseURL: externalBaseURL || 'http://localhost:4173',
    trace: 'on-first-retry',
    ...(e2eProxy
      ? {
          proxy: { server: e2eProxy, bypass: 'localhost,127.0.0.1' },
          ignoreHTTPSErrors: true,
        }
      : {}),
  },
  // No local server when the suite points at a deployed URL.
  webServer: externalBaseURL
    ? undefined
    : {
        command: 'npm run preview -- --port 4173 --strictPort',
        url: 'http://localhost:4173',
        reuseExistingServer: !process.env.CI,
        timeout: 120 * 1000,
      },
  projects: [
    {
      name: 'guest',
      testMatch: ['**/guest.spec.js', '**/no-demo-data.spec.js', '**/redis-cache-auth.spec.js'],
      use: { browserName: 'chromium' },
    },
    {
      name: 'listener',
      testMatch: '**/listener.spec.js',
      use: { browserName: 'chromium' },
    },
    {
      name: 'admin',
      testMatch: '**/admin.spec.js',
      use: { browserName: 'chromium' },
    },
  ],
})

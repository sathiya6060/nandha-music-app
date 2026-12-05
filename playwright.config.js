// Playwright E2E config — Nandha Music (29 Nov 2026, backlog items #8 + #9).
// Three projects, one per audience:
//  - guest: no sign-in. EVERY guest spec is mapped here — a spec file
//    that matches no project silently never runs, which is how core
//    flows stayed unproven (permanent gate, 5 Dec 2026). The
//    permanent-gate spec never skips and enforces zero console /
//    network / CSP errors plus version.json commit provenance.
//    Backend-only guest tests skip in unconfigured CI; the core guest
//    flow does not. Runs in CI with no backend and no secrets.
//  - listener: signed-in listener (sign up, sign in, like, playlists,
//    offline). Needs E2E_LISTENER_EMAIL / E2E_LISTENER_PASSWORD (CI
//    secrets); every test skips cleanly without them — see
//    e2e/auth.js and docs/staging.md §5.
//  - admin: signed-in admin (track/album/artist/playlist CRUD, user
//    role change). Needs E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD (+ the
//    listener pair for the role-change test); skips cleanly without.
//  - signed-playback.spec.js is deliberately NOT in this config: it
//    is the credentialed live synthetic (playwright.synthetic.config.js
//    + .github/workflows/synthetic.yml), never a PR gate.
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

// E2E_PORT (default 4173): override when another preview server already
// holds 4173 (e.g. parallel local runs) — E2E_PORT=4174 npm run test:e2e.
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
  // Visual baselines live in e2e/visual-baselines/ (not the Playwright
  // default per-spec snapshot dir) so they are easy to review in a PR.
  snapshotPathTemplate: '{testDir}/visual-baselines/{arg}{ext}',
  use: {
    baseURL: externalBaseURL || `http://localhost:${e2ePort}`,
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
        // Serves dist/ with public/_headers applied so CSP/security
        // headers are really exercised (vite preview ignores them).
        command: `node scripts/e2e-server.mjs --port ${e2ePort}`,
        url: `http://localhost:${e2ePort}`,
        reuseExistingServer: !process.env.CI,
        timeout: 120 * 1000,
      },
  projects: [
    {
      name: 'guest',
      testMatch: [
        '**/permanent-gate.spec.js',
        '**/guest.spec.js',
        '**/no-demo-data.spec.js',
        '**/redis-cache-auth.spec.js',
        '**/auth-hardening.spec.js',
        '**/delete-account.spec.js',
        '**/monitoring.spec.js',
        '**/playlists.spec.js',
        '**/privacy.spec.js',
        '**/release-scheduling.spec.js',
        '**/search-server.spec.js',
        // Visual regression + axe a11y (backlog #9): guest flows, no
        // auth — they run in CI too (visual.spec.js skips the baseline
        // comparison for backend routes there and captures the error
        // state instead; a11y audits whatever state the route settled
        // in — see e2e/visual.spec.js and e2e/a11y.spec.js).
        '**/visual.spec.js',
        '**/a11y.spec.js',
      ],
      use: { browserName: 'chromium' },
    },
    {
      name: 'listener',
      testMatch: ['**/listener.spec.js', '**/offline.spec.js'],
      use: { browserName: 'chromium' },
    },
    {
      name: 'admin',
      testMatch: '**/admin.spec.js',
      use: { browserName: 'chromium' },
    },
  ],
})

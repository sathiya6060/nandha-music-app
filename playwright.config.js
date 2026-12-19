// Playwright E2E config — Nandha Music (29 Nov 2026, backlog items #8 + #9).
// Three projects, one per audience:
//  - guest: no sign-in. EVERY guest spec is mapped here — a spec file
//    that matches no project silently never runs, which is how core
//    flows stayed unproven (permanent gate, 5 Dec 2026). The
//    permanent-gate spec never skips and enforces zero console /
//    network / CSP errors plus version.json commit provenance.
//    Every guest test runs against the mock backend.
//  - listener: signed-in listener (sign up, sign in, like, playlists,
//    offline) against the deterministic mock backend
//    (e2e/mock-backend.js) — no secrets, no skips.
//  - admin: signed-in admin (track/album/artist/playlist CRUD, user
//    role change) against the same mock backend.
//  - Live-only specs are deliberately NOT in this config:
//    signed-playback, delete-account and redis-cache-auth assert
//    against the LIVE backend, so they live in
//    playwright.synthetic.config.js (+ synthetic.yml), never a PR
//    gate, and FAIL LOUDLY when their secrets/env are missing.
// NO-SKIP RULE (owner order 5 Dec 2026): this core suite must run
// 100% with 0 skipped. scripts/check-e2e-no-skips.mjs enforces it in
// CI (npm run test:e2e chains it); a skip here is a build failure.
// All three run on every PR (npm run test:e2e) and block merge on fail
// (see .github/workflows/ci.yml and docs/staging.md §9).
// The webServer REBUILDS the app with a fake Supabase URL
// (https://e2e.supabase.co — scripts/e2e-server.mjs maps the pinned production host in the CSP to it) and serves
// dist/ with public/_headers. Every request to that host is
// intercepted by e2e/mock-backend.js, so the full client flow runs
// deterministically with no network and no secrets. Set
// PLAYWRIGHT_BASE_URL only for a deployed preview whose backend is
// the mock host (rare); live-site proof is the synthetic config.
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
  globalSetup: './scripts/e2e-visual-baselines.mjs',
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
    // Service-worker registration is stubbed in e2e/mock-backend.js
    // (a live worker re-issues API fetches where page.route cannot
    // intercept them; Playwright's block mode logs a console warning
    // that would trip the zero-console gate).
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
        // Rebuild with the mock-backend env, then serve dist/ with
        // public/_headers applied so CSP/security headers are really
        // exercised (vite preview ignores them).
        command: `npm run build && node scripts/e2e-server.mjs --port ${e2ePort}`,
        env: {
          VITE_SUPABASE_URL: 'https://e2e.supabase.co',
          VITE_SUPABASE_ANON_KEY: 'e2e-mock-anon-key',
          VITE_UPSTASH_REDIS_REST_URL: '',
          VITE_UPSTASH_REDIS_REST_TOKEN: '',
          VITE_TURNSTILE_SITE_KEY: '',
          VITE_SENTRY_DSN: '',
          VITE_ANALYTICS_PROVIDER: '',
          VITE_ANALYTICS_KEY: '',
          NANDHA_COMMIT_SHA:
            process.env.EXPECTED_COMMIT_SHA || process.env.GITHUB_SHA || '',
        },
        url: `http://localhost:${e2ePort}`,
        reuseExistingServer: !process.env.CI,
        timeout: 120 * 1000,
      },
  projects: [
    {
      name: 'guest',
      testMatch: [
        '**/permanent-gate.spec.js',
        '**/mobile-390-ux.spec.js',
      '**/gaps-gate.spec.js',
        '**/live-cover.spec.js',
        '**/guest.spec.js',
        '**/no-demo-data.spec.js',
        '**/auth-hardening.spec.js',
        '**/monitoring.spec.js',
        '**/playlists.spec.js',
        '**/privacy.spec.js',
        '**/security.spec.js',
        '**/release-scheduling.spec.js',
        '**/search-server.spec.js',
        // Visual regression + axe a11y (backlog #9): loaded-state
        // baselines from the deterministic mock catalog; every route
        // compares, nothing skips.
        '**/visual.spec.js',
        '**/a11y.spec.js',
        '**/protection-gates.spec.js',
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
      testMatch: ['**/admin.spec.js', '**/full-cover.spec.js'],
      use: { browserName: 'chromium' },
    },
  ],
})

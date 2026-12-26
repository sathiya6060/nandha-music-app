// Live-backend synthetic — live site / live Edge Functions only.
// Specs: signed-playback (credentialed), delete-account +
// redis-cache-auth (live Edge Function auth gates). These truly
// need the real backend, so they are NOT in the no-skip core suite;
// instead they FAIL LOUDLY when secrets/env are missing (never a
// silent skip). Owner setup: GitHub secrets E2E_LISTENER_EMAIL /
// E2E_LISTENER_PASSWORD (dedicated plain-listener account) and
// VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (public values) in
// .github/workflows/synthetic.yml env.
//
// Separate from playwright.config.js on purpose: this run signs in
// with a dedicated listener test account, so trace/video/screenshot
// capture is OFF, retries are 0, and it never runs as a PR gate.
// Target defaults to production; PLAYWRIGHT_BASE_URL can point at a
// staging preview once staging exists.
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/signed-playback.spec.js', '**/delete-account.spec.js', '**/redis-cache-auth.spec.js'],
  timeout: 150 * 1000, // 75s signed-playback poll (run 54) + sign-in
  forbidOnly: true,
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'https://nandhamusic.pages.dev',
    browserName: 'chromium',
    // System Chrome (AAC decode) + no-user-gesture autoplay policy:
    // signed mint is async, so by the time HLS canplay fires the
    // original click's transient activation has expired and headless
    // Chrome leaves audio paused at currentTime 0 (synthetic #38).
    // A real listener tap is still exercised by the spec clicks;
    // this only stops the headless autoplay gate masking playback.
    channel: 'chrome',
    launchOptions: {
      args: ['--autoplay-policy=no-user-gesture-required'],
    },
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
})

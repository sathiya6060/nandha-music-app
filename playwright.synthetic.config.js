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
  timeout: 90 * 1000,
  forbidOnly: true,
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'https://nandhamusic.pages.dev',
    browserName: 'chromium',
    // System Chrome, not Playwright's headless-shell Chromium: the
    // shell build ships without proprietary AAC decoding, so signed
    // HLS segments never decode and currentTime stays 0 even though
    // mint/duration/src pass. Chrome (preinstalled on GitHub runners)
    // decodes AAC like a real listener browser.
    channel: 'chrome',
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
})
// PR #228: channel chrome is the AAC fix; do not revert to headless shell.

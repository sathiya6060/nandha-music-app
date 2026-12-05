// Credentialed signed-in playback synthetic — live site only.
//
// Separate from playwright.config.js on purpose: this run signs in
// with a dedicated listener test account, so trace/video/screenshot
// capture is OFF, retries are 0, and it never runs as a PR gate.
// Target defaults to production; PLAYWRIGHT_BASE_URL can point at a
// staging preview once staging exists.
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/signed-playback.spec.js',
  timeout: 90 * 1000,
  forbidOnly: true,
  retries: 0,
  workers: 1,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'https://nandhamusic.pages.dev',
    browserName: 'chromium',
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
})

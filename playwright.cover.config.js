// E2E cover gate against a REAL deployment (preview before release, live
// after). Read-only guest, no secrets. Target: PLAYWRIGHT_BASE_URL (required
// — an unset target would silently test nothing).
import { defineConfig } from '@playwright/test'

if (!process.env.PLAYWRIGHT_BASE_URL) {
  throw new Error('PLAYWRIGHT_BASE_URL is required for playwright.cover.config.js')
}

export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/live-cover.spec.js'],
  timeout: 120 * 1000,
  forbidOnly: true,
  retries: 1, // one retry for network flake; a deterministic regression fails twice
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL,
    browserName: 'chromium',
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
})

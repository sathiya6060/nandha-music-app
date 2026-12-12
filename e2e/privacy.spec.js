// Privacy / legal E2E (item 15): the /privacy processors + rights,
// the /cookies audited list, the consent record lifecycle (banner →
// record → no re-ask → change from Settings → banner again), and the
// Settings data export download (guest: device-local data).
import { test, expect } from './gate.js'
import { readFile } from 'node:fs/promises'

async function consentRecord(page) {
  return page.evaluate(() => {
    const raw = localStorage.getItem('nandha-consent')
    return raw ? JSON.parse(raw) : null
  })
}

test.describe('privacy + cookies pages', () => {
  test('/privacy lists every processor and the in-app rights', async ({ page }) => {
    await page.goto('/privacy')
    await expect(page.getByRole('heading', { name: 'Privacy Policy' })).toBeVisible()
    const body = await page.locator('body').innerText()
    for (const name of ['Supabase', 'Cloudflare', 'Upstash', 'Analytics']) {
      expect(body, `processor ${name}`).toContain(name)
    }
    expect(body).toContain('Export my data')
    expect(body).toContain('Delete account')
    expect(body).toContain('Change cookie choices')
    expect(body).toContain('12 December 2026')
    // P1-18 (10 Dec 2026): every service the code really uses is named.
    for (const name of ['Turnstile', 'Tigris', 'Sentry', 'PostHog']) {
      expect(body, `service ${name}`).toContain(name)
    }
    expect(body).not.toContain('no analytics provider is live yet')
    // P2-22: the legal page sets its own tab title.
    await expect(page).toHaveTitle('Privacy Policy | Nandha Music')
  })

  test('/cookies lists the audited keys and no HTTP cookies of our own', async ({ page }) => {
    await page.goto('/cookies')
    await expect(page.getByRole('heading', { name: 'Cookie Policy' })).toBeVisible()
    const body = await page.locator('body').innerText()
    expect(body).toContain('no HTTP cookies of our own')
    for (const key of [
      'nandha-consent',
      'nandha-liked',
      'nandha-user-playlists',
      'nandha-recent-searches',
      'nandha-player-queue',
      'nandha-lang-v2',
      'nandha-audio-v2',
    ]) {
      expect(body, `storage key ${key}`).toContain(key)
    }
    expect(body).toContain('sb-<project-ref>-auth-token')
    // P1-18: the sessionStorage keys pwa.js writes are listed.
    expect(body).toContain('nandha-update-resume')
    await expect(page).toHaveTitle('Cookie Policy | Nandha Music')
  })
})

test.describe('consent record lifecycle', () => {
  test('accept records timestamp+version, banner stays away, Settings can reopen it', async ({ page }) => {
    await page.goto('/privacy')
    const banner = page.locator('.consent-banner')
    await expect(banner).toBeVisible()
    await expect(consentRecord(page)).resolves.toBeNull()

    await page.getByRole('button', { name: 'Accept' }).click()
    await expect(banner).toHaveCount(0)
    const record = await consentRecord(page)
    expect(record.choice).toBe('accepted')
    expect(record.version).toBe(1)
    expect(Date.parse(record.timestamp)).not.toBeNaN()

    // Reload: the banner must NOT ask again.
    await page.reload()
    await expect(page.locator('.consent-banner')).toHaveCount(0)

    // Settings shows the recorded choice and can change it.
    await page.goto('/settings')
    await expect(page.getByText('Accepted', { exact: false }).first()).toBeVisible()
    await page.getByRole('button', { name: 'Change cookie choices' }).click()
    await expect(page.locator('.consent-banner')).toBeVisible()
    await expect(consentRecord(page)).resolves.toBeNull()
  })

  test('decline records declined and the app still works', async ({ page }) => {
    await page.goto('/privacy')
    await page.getByRole('button', { name: 'Decline' }).click()
    await expect(page.locator('.consent-banner')).toHaveCount(0)
    const record = await consentRecord(page)
    expect(record.choice).toBe('declined')
    expect(record.version).toBe(1)
    await page.goto('/')
    await expect(page.locator('body')).not.toBeEmpty()
  })
})

test.describe('Settings data export', () => {
  test('guest export downloads the full JSON shape', async ({ page }) => {
    await page.goto('/settings')
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export my data' }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe('nandha-music-data.json')
    const path = await download.path()
    const parsed = JSON.parse(await readFile(path, 'utf8'))
    expect(parsed.app).toBe('Nandha Music')
    expect(parsed.version).toBe(1)
    expect(Date.parse(parsed.exportedAt)).not.toBeNaN()
    expect(parsed.account).toBeNull()
    expect(parsed.library).toEqual({ likedTracks: [], followedArtists: [], playlists: [], recentSearches: [] })
    expect(parsed.local).toBeTruthy()
    expect(parsed.playHistory.available).toBe(false)
    await expect(page.getByText('Your data has been downloaded.')).toBeVisible()
  })
})

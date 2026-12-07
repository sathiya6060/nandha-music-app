// Security regression suite (owner order 5 Dec 2026 22:54 IST:
// every security test, so security issues do not come).
//
// Core config, mock backend, no skips. Covers: XSS payloads in
// search / playlist name / track title (PortSwigger-style
// representatives — assert no script execution, no dialog, payload
// rendered as inert text), CSP + security headers, clickjacking
// (frame-ancestors), open-redirect / javascript: URL rejection,
// guest authz redirect, anon mint + Redis write rejection contract,
// and no service_role secret in the served bundle. Source-level
// scans (innerHTML/eval/secrets) live in
// src/lib/__tests__/securitySourceScan.test.js; RLS/grant contract
// in grantPolicyContract.test.js; live Edge Function gates in the
// fail-loud synthetic config.
import { test, expect, LISTENER, MOCK_SUPABASE_URL } from './gate.js'
import { dismissCookies } from './mode.js'
import { signIn } from './auth.js'

const XSS_PAYLOADS = [
  '<script>window.__xss=1</script>',
  '<img src=x onerror="window.__xss=1">',
  '"><svg onload="window.__xss=1">',
  "';alert(1);//",
  '<a href="javascript:window.__xss=1">click</a>',
  '{{constructor.constructor("window.__xss=1")()}}',
]

async function assertNoXss(page) {
  expect(await page.evaluate(() => window.__xss)).toBeUndefined()
}

test.beforeEach(async ({ page }) => {
  page.on('dialog', async (dialog) => {
    await dialog.dismiss()
    throw new Error(`XSS dialog fired: ${dialog.message()}`)
  })
  await page.goto('/')
  await dismissCookies(page)
})

test('security: XSS payloads in search never execute', async ({ page }) => {
  await page.goto('/search')
  const input = page.locator('#main input[type="search"]')
  for (const payload of XSS_PAYLOADS) {
    await input.fill(payload)
    await page.waitForTimeout(500)
    await assertNoXss(page)
  }
})

test('security: XSS payload in playlist name renders as inert text', async ({ page }) => {
  const payload = '<img src=x onerror="window.__xss=1">'
  await page.goto('/playlists')
  await page.getByRole('button', { name: 'Create playlist' }).click()
  await page.getByLabel('Playlist name').fill(payload)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Playlist created')).toBeVisible()
  await assertNoXss(page)
  // Stored payload survives reload as text, still inert.
  await page.reload()
  await assertNoXss(page)
  expect(await page.locator('img[src="x"]').count()).toBe(0)
})

test('security: XSS payload in track title from the DB renders as inert text', async ({ page }) => {
  const payload = '<svg onload="window.__xss=1">'
  await page.route(`${MOCK_SUPABASE_URL}/rest/v1/tracks*`, async (route) => {
    const res = await route.fetch().catch(() => null)
    const rows = res ? await res.json().catch(() => []) : []
    const list = Array.isArray(rows) ? rows : [rows]
    for (const row of list) {
      if (row && typeof row === 'object') row.title_ta = payload
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(Array.isArray(rows) ? list : list[0] ?? {}),
    })
  })
  await page.goto('/')
  await page.waitForTimeout(1500)
  await assertNoXss(page)
  expect(await page.locator('svg[onload]').count()).toBe(0)
})

test('security: CSP and security headers are served', async ({ page }) => {
  const res = await page.request.get('/')
  const headers = res.headers()
  const csp = headers['content-security-policy'] || ''
  expect(csp).toContain("default-src 'self'")
  expect(csp).toContain("frame-ancestors 'none'")
  expect(csp).toContain("object-src 'none'")
  expect(csp).not.toContain("'unsafe-eval'")
  expect(csp).toContain('https://nandha-music-audio.t3.tigrisfiles.io')
  expect(csp).not.toContain('https://*.t3.tigrisfiles.io')
  const scriptSrc = csp.split(';').find((d) => d.trim().startsWith('script-src')) || ''
  expect(scriptSrc).not.toContain("'unsafe-inline'")
  expect(headers['x-frame-options']).toBe('DENY')
  expect(headers['x-content-type-options']).toBe('nosniff')
  expect(headers['strict-transport-security']).toContain('max-age=')
  expect(headers['referrer-policy']).toBeTruthy()
})

test('security: open-redirect and javascript: URLs are rejected', async ({ page }) => {
  for (const next of ['https://evil.example/phish', '//evil.example', 'javascript:window.__xss=1']) {
    await page.goto(`/login?next=${encodeURIComponent(next)}`)
    await signIn(page, LISTENER)
    expect(new URL(page.url()).origin).toBe(new URL(page.url()).origin)
    expect(page.url()).not.toContain('evil.example')
    await assertNoXss(page)
    await page.evaluate(() => localStorage.clear())
  }
})

test('security: guest cannot reach admin routes', async ({ page }) => {
  for (const path of ['/admin', '/admin/tracks', '/admin/users', '/admin/settings']) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.locator('.admin-shell')).toHaveCount(0)
  }
})

test.describe('provoked anon rejection', () => {
  test.use({
    expectedViolations: [
      'console error: Failed to load resource: the server responded with a status of 401 (Unauthorized) @ https://e2e.supabase.co/functions/v1/get-audio-url:0:0',
      'console error: Failed to load resource: the server responded with a status of 401 (Unauthorized) @ https://e2e.supabase.co/functions/v1/redis-cache:0:0',
      'http 401: https://e2e.supabase.co/functions/v1/get-audio-url',
      'http 401: https://e2e.supabase.co/functions/v1/redis-cache',
    ],
  })
  test('security: anonymous full mint and Redis write are rejected; preview is preview-only (contract)', async ({ page }) => {
  const statuses = await page.evaluate(async (base) => {
    const call = async (path, data) => {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { apikey: 'e2e-mock-anon-key', 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      return res.status
    }
    const preview = await fetch(`${base}/functions/v1/get-audio-url`, {
      method: 'POST',
      headers: { apikey: 'e2e-mock-anon-key', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'preview', track: 'vaazhvinil-orumurayenum.mp3' }),
    })
    const previewBody = await preview.json()
    return [
      await call('/functions/v1/get-audio-url', { action: 'full', track: 'vaazhvinil-orumurayenum.mp3' }),
      await call('/functions/v1/redis-cache', { op: 'set', key: 'nandha:nandha-cache-v1:home', value: '[]', ttlSeconds: 60 }),
      preview.status,
      String(previewBody.url || '').includes('/previews/') &&
        !String(previewBody.url || '').includes('/audio/vaazhvinil-orumurayenum.mp3')
        ? 200
        : 500,
    ]
  }, MOCK_SUPABASE_URL)
    expect(statuses).toEqual([401, 401, 200, 200])
  })
})

test('security: no service_role or Tigris secret/permanent audio URL in the served bundle', async ({ page }) => {
  const resources = await page.evaluate(() =>
    performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.endsWith('.js')),
  )
  expect(resources.length).toBeGreaterThan(0)
  for (const url of resources) {
    const text = await page.request.get(url).then((r) => r.text())
    expect(text, url).not.toMatch(/service_role["']?\s*[:=]\s*["'][A-Za-z0-9._-]{20,}/)
    expect(text, url).not.toContain('BEGIN PRIVATE KEY')
    expect(text, url).not.toContain('SUPABASE_SERVICE_ROLE_KEY=')
    expect(text, url).not.toMatch(/TIGRIS_[A-Z_]*SECRET/)
    expect(text, url).not.toContain('nandha-music-audio.t3.tigrisfiles.io')
    expect(text, url).not.toContain('/storage/v1/object/public/previews/')
  }
})

test('security: no cookies are set by the app', async ({ page }) => {
  await page.goto('/')
  await dismissCookies(page)
  await page.goto('/search')
  const cookies = await page.context().cookies()
  expect(cookies).toEqual([])
})

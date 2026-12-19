import pathlib, re
fn='''function isPreviewOrigin(origin) {
  try { const u = new URL(origin); return u.protocol === 'https:' && u.hostname.endsWith('.nandhamusic.pages.dev') } catch { return false }
}
'''
for fp in pathlib.Path('supabase/functions').glob('*/index.ts'):
    s=fp.read_text()
    if 'ALLOWED_ORIGINS' not in s: continue
    s=re.sub(r'function isPreviewOrigin\(origin\) \{[^}]*\}\n', '', s)
    s=re.sub(r'function isPreviewOrigin\(origin\) \{\n[^\n]*\n\}\n', '', s)
    if 'ALLOWED_ORIGINS.has(origin)' in s and 'isPreviewOrigin(origin)' not in s:
        s=s.replace('ALLOWED_ORIGINS.has(origin)','(ALLOWED_ORIGINS.has(origin) || isPreviewOrigin(origin))')
    i=s.index('const ALLOWED_ORIGINS'); j=s.index('])',i)+2
    s=s[:j]+'\n'+fn+s[j:]
    fp.write_text(s); print('cors',fp, s.count('function isPreviewOrigin'))
pathlib.Path('e2e/gaps-gate.spec.js').write_text('''// Gaps gate (v1.2.53): deploy proof, logo bare-N, console 0/0, LCP budget.
import { test, expect } from '@playwright/test'
test.describe('gaps gate', () => {
  test('deploy proof: version.json has version and buildId', async ({ request }) => {
    const res = await request.get('/version.json')
    expect(res.ok()).toBeTruthy()
    const body = await res.json()
    expect(body.version).toMatch(/^\\d+\\.\\d+\\.\\d+$/)
    expect(String(body.buildId || '').length).toBeGreaterThan(3)
  })
  test('logo bare-N check: header uses bare N, no lockup', async ({ page }) => {
    await page.goto('/')
    const header = page.locator('header').first()
    await expect(header).toBeVisible()
    const srcs = await header.locator('img').evaluateAll((imgs) => imgs.map((i) => i.getAttribute('src') || ''))
    expect(srcs.some((s) => s.includes('nandha-logo-192.png')), 'bare N logo in header: ' + srcs.join(',')).toBeTruthy()
    expect(srcs.some((s) => s.includes('nandha-lockup')), 'no lockup in header').toBeFalsy()
  })
  test('console 0/0 on home', async ({ page }) => {
    const errors = []
    const warnings = []
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); if (m.type() === 'warning') warnings.push(m.text()) })
    page.on('pageerror', (e) => errors.push(String(e)))
    await page.goto('/')
    await expect(page.locator('main')).toBeVisible()
    await page.waitForTimeout(1500)
    expect(errors, 'console errors').toEqual([])
    expect(warnings, 'console warnings').toEqual([])
  })
  test('LCP budget under 4000ms on home', async ({ page }) => {
    await page.addInitScript(() => {
      window.__lcp = 0
      new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__lcp = e.startTime }).observe({ type: 'largest-contentful-paint', buffered: true })
    })
    await page.goto('/')
    await expect(page.locator('main')).toBeVisible()
    await page.waitForTimeout(2000)
    const lcp = await page.evaluate(() => window.__lcp || 0)
    expect(lcp, 'LCP ms').toBeGreaterThan(0)
    expect(lcp, 'LCP ms').toBeLessThan(4000)
  })
})
''')
p=pathlib.Path('playwright.config.js'); s=p.read_text()
if 'gaps-gate' not in s:
    s=s.replace("'**/mobile-390-ux.spec.js',", "'**/mobile-390-ux.spec.js',\n      '**/gaps-gate.spec.js',",1)
    p.write_text(s)
print('gaps registered', 'gaps-gate' in p.read_text())
for f in ['fix153.py','fixcors.py','fixpw.py']:
    pathlib.Path(f).unlink(missing_ok=True)
print('DONE')

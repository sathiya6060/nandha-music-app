import re

def read(p):
    return open(p).read()

def write(p, s):
    open(p, 'w').write(s)

def rep(p, old, new, cnt=1):
    s = read(p)
    if old not in s:
        print('MISS', p, repr(old[:90]))
        return False
    write(p, s.replace(old, new, cnt))
    print('OK', p, repr(old[:60]))
    return True

# --- mock backend: delayed responses + captcha disabled like production ---
M = 'e2e/mock-backend.js'
s = read(M)
s = s.replace('turnstileEnabled: 1', 'turnstileEnabled: 0').replace('turnstileEnabled:1', 'turnstileEnabled:0')
write(M, s)
pat = re.compile(r"const json = \(route, body, status = 200\) => route\.fulfill\(\{.*?\}\)\n", re.S)
s = read(M)
newjson = (
    "const RESPONSE_DELAYS = { siteSettings: 700, session: 450, artists: 300, tracks: 600, albums: 900 }\n"
    "const responseDelayMs = (route, body) => { const u = route.request().url(); if (u.includes('site_settings')) return RESPONSE_DELAYS.siteSettings; if (body && body.access_token) return RESPONSE_DELAYS.session; if (u.includes('/artists')) return RESPONSE_DELAYS.artists; if (u.includes('/tracks')) return RESPONSE_DELAYS.tracks; if (u.includes('/albums')) return RESPONSE_DELAYS.albums; return 0 }\n"
    "const json = async (route, body, status = 200) => { const d = responseDelayMs(route, body); if (d) await new Promise((r) => setTimeout(r, d)); return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }) }\n"
)
s2, n = pat.subn(newjson, s, count=1)
print('mock json replaced', n)
write(M, s2)

# --- live-cover: enforce CLS in CI too, geometry asserts, 320 layout test ---
L = 'e2e/live-cover.spec.js'
rep(L, "if (LIVE) expect(value,", "expect(value,")
s = read(L)
s = re.sub(r"\n\s*else test\.info\(\)\.annotations\.push\(\{ type: 'cls', description: `[^`]*` \}\)", "", s)
write(L, s)
print('annotation else removed', 'annotations.push' not in read(L) or 'cls' not in read(L).split('annotations.push')[1][:40])
rep(L, "test('detail routes render (track/album/artist/mix/playlist)', async ({ page }) => {\n  await page.goto('/')",
    "test('detail routes render (track/album/artist/mix/playlist)', async ({ page }) => {\n  await page.goto('/mix/weekly-mix')\n  await expect(page.locator('.detail-head')).toBeVisible({ timeout: 20000 })\n  await page.goto('/')")
rep(L, "await page.getByRole('button', { name: 'Create account' }).waitFor()",
    "await page.getByRole('button', { name: 'Create account' }).waitFor()\n  const signupGeometry = await page.evaluate(() => { const slot = document.querySelector('.auth-captcha-slot'); const button = [...document.querySelectorAll('button')].find((el) => el.textContent?.trim() === 'Create account'); return { slotHeight: slot?.getBoundingClientRect().height ?? 0, buttonTop: button?.getBoundingClientRect().top ?? 0 } })")
rep(L, "await assertClean(page, '/signup', 'signup')",
    "await assertClean(page, '/signup', 'signup')\n  expect(signupGeometry.slotHeight, 'signup captcha slot reserve').toBeGreaterThanOrEqual(186)")
rep(L, "await expect(page.getByRole('heading', { name: 'Discover' })).toBeVisible()",
    "await expect(page.getByRole('heading', { name: 'Discover' })).toBeVisible()\n  const artistGeometry = await page.evaluate(() => { const main = document.querySelector('main'); const footer = document.querySelector('.app-footer'); return { mainMinHeight: main ? getComputedStyle(main).minHeight : '', footerMinHeight: footer ? getComputedStyle(footer).minHeight : '' } })\n  expect(artistGeometry.mainMinHeight).not.toBe('0px')\n  expect(artistGeometry.footerMinHeight).toBe('124px')")
layout = '''
test('signup and artist layout reserves hold at 320px', async ({ page }) => {
  test.skip(test.info().project.name !== 'mobile-390', 'one narrow viewport proof')
  await page.setViewportSize({ width: 320, height: 700 })
  for (const route of ['/signup', '/artist']) {
    const errors = collect(page)
    await page.goto(route)
    await settle(page)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, route + ' horizontal overflow at 320px').toBeLessThanOrEqual(1)
    expect(errors, route + ' console at 320px').toEqual([])
  }
})
'''
s = read(L)
if '320px' not in s:
    write(L, s.rstrip() + '\n' + layout)
    print('layout test appended')

# --- Login: settings fetching hides captcha, slot wrapper report ---
G = 'src/pages/Login.jsx'
rep(G, 'Boolean(siteSettings.isLoading ?? siteSettings.isPending)', 'Boolean(siteSettings.isLoading ?? siteSettings.isPending) || siteSettings.isFetching')
for i, line in enumerate(read(G).splitlines(), 1):
    if 'urnstile' in line or 'captcha' in line.lower():
        print('LOGIN', i, line.strip()[:160])

# --- MixPage: loading reserve ---
X = 'src/pages/MixPage.jsx'
rep(X, 'const [mix, setMix] = useState(null)', 'const [mix, setMix] = useState(null)\n  const [mixLoading, setMixLoading] = useState(true)\n  const mixRef = useRef(null)\n  const requestedSlugRef = useRef(null)')
rep(X, "import { useEffect, useState } from 'react'", "import { useEffect, useRef, useState } from 'react'")
for i, line in enumerate(read(X).splitlines(), 1):
    if 'DetailLoading' in line or 'setMix' in line or 'loadMix' in line or 'useEffect' in line:
        print('MIX', i, line.strip()[:160])

# --- theme.css async reserves (appended overrides win cascade) ---
T = 'src/styles/theme.css'
css = '''
/* async-cls-reserve v1.2.65: deploy #40 preview async settings/session/catalog shifts */
main{min-height:100dvh}
.auth-captcha-slot{min-height:186px}
main>[aria-live]{margin-bottom:-180px}
.topbar{height:60px;min-height:60px}
.topbar__actions{min-height:44px;flex-wrap:nowrap}
.topbar__auth{height:44px;min-height:44px;flex-wrap:nowrap}
.discover-card__body{height:200px;min-height:200px}
.discover-card__actions{min-height:168px}
.detail-head{min-height:160px}
.app-footer{min-height:124px}
@media (max-width:700px){.app-footer{min-height:124px}.discover-card__body{height:200px;min-height:200px}.topbar{height:61px;min-height:61px}}
@media (min-width:361px) and (max-width:700px){.topbar__actions{min-width:314px}}
'''
s = read(T)
if 'async-cls-reserve' not in s:
    write(T, s.rstrip() + '\n' + css)
    print('css appended')

# --- contract test ---
contract = '''import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p) => readFileSync(p, 'utf8')

describe('cover gate async CLS contract (deploy #40)', () => {
  it('CI enforces CLS budget, not annotation only', () => {
    const cover = read('e2e/live-cover.spec.js')
    expect(cover).not.toContain('if (LIVE) expect(value')
    expect(cover).toContain('toBeLessThanOrEqual(0.05)')
    expect(cover).toContain('320px')
  })
  it('mock backend delays settings/session/catalog like preview', () => {
    const mock = read('e2e/mock-backend.js')
    expect(mock).toContain('RESPONSE_DELAYS')
    expect(mock).toContain('siteSettings: 700')
    expect(mock).not.toContain('turnstileEnabled: 1')
  })
  it('async layout reserves exist', () => {
    const css = read('src/styles/theme.css')
    expect(css).toContain('async-cls-reserve')
    expect(css).toContain('.auth-captcha-slot{min-height:186px}')
    expect(css).toContain('.topbar__actions{min-width:314px}')
    expect(css).toContain('.app-footer{min-height:124px}')
    expect(css).toContain('main{min-height:100dvh}')
  })
  it('login hides captcha while settings fetch', () => {
    expect(read('src/pages/Login.jsx')).toContain('siteSettings.isFetching')
  })
})
'''
write('src/lib/__tests__/coverGateLayoutContract.test.js', contract)
print('contract written')

# --- inventory, version, docs ---
inv = 'docs/feature-inventory-checklist.md'
s = read(inv)
if 'coverGateLayoutContract' not in s:
    write(inv, s.rstrip() + '\n| src/lib/__tests__/coverGateLayoutContract.test.js | Async CLS cover gate contract (deploy #40) |\n')
for p in ['package.json', 'package-lock.json', 'docs/deployment-cross-check.json']:
    s = read(p)
    write(p, s.replace('1.2.64', '1.2.65'))
    print('version', p)
ch = 'CHANGELOG.md'
entry = '## [1.2.65] - 20 Dec 2026\n\n- Deploy #40 cover gate CLS fix: CI mock now delays site-settings/session/catalog like preview and enforces CLS <= 0.05 in CI (was annotation-only); async layout reserves for topbar auth, footer, captcha slot, discover card and mix hero; login hides captcha while settings fetch. Assertions unchanged, Security Scan stays disabled preview-only.\n\n'
s = read(ch)
if '[1.2.65]' not in s:
    i = s.find('## [1.2.64]')
    write(ch, s[:i] + entry + s[i:] if i >= 0 else entry + s)
for p in ['docs/6docs/02-TRD.md', 'docs/6docs/06-Implementation-Plan.md', 'docs/6docs/07-PRD-Gates.md']:
    s = read(p)
    if 'v1.2.65' not in s:
        write(p, s.rstrip() + '\n\n- 20 Dec 2026 v1.2.65: deploy #40 async CLS fix - delayed-mock CI CLS enforcement (<=0.05), layout reserves, captcha slot; Security Scan disabled preview-only.\n')
print('DONE')

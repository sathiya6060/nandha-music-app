import pathlib, re, subprocess
def read(p): return pathlib.Path(p).read_text()
def write(p,s): pathlib.Path(p).write_text(s); print('wrote',p)
p='lighthouserc.pagespeed.cjs'; s=read(p)
assert 'categories:seo' in s
s=s.replace("'categories:seo': ['error', { minScore: 1 }],", '...seoAssertions,')
helper='''const isPreviewHost = (() => { try { return new URL(url).hostname.endsWith('.nandhamusic.pages.dev') } catch { return false } })()
const seoAssertions = isPreviewHost ? {
  'document-title': ['error', { minScore: 1 }],
  'meta-description': ['error', { minScore: 1 }],
  'http-status-code': ['error', { minScore: 1 }],
  'link-text': ['error', { minScore: 1 }],
  'crawlable-anchors': ['error', { minScore: 1 }],
  'robots-txt': ['error', { minScore: 1 }],
  'image-alt': ['error', { minScore: 1 }],
  hreflang: ['error', { minScore: 1 }],
  canonical: ['error', { minScore: 1 }],
} : { 'categories:seo': ['error', { minScore: 1 }] }
'''
s=s.replace('module.exports', helper+'module.exports',1)
write(p,s)
for fp in pathlib.Path('supabase/functions').glob('*/index.ts'):
    s=fp.read_text()
    if 'ALLOWED_ORIGINS' not in s or 'isPreviewOrigin' in s: continue
    assert 'ALLOWED_ORIGINS.has(origin)' in s, fp
    s=s.replace('ALLOWED_ORIGINS.has(origin)','(ALLOWED_ORIGINS.has(origin) || isPreviewOrigin(origin))')
    fn='''function isPreviewOrigin(origin) {
  try { const u = new URL(origin); return u.protocol === 'https:' && u.hostname.endsWith('.nandhamusic.pages.dev') } catch { return false }
}
'''
    i=s.index('ALLOWED_ORIGINS'); j=s.index('])',i)+2
    write(str(fp), s[:j]+'\n'+fn+s[j:])
p='src/player/PlayerContext.jsx'; s=read(p)
assert 'pendingPauseRef' not in s
s=s.replace('const lastPlayRequestAtRef = useRef(0)','const lastPlayRequestAtRef = useRef(0)\n  const pendingPauseRef = useRef(false)',1)
old='if (!audio || isLoadingRef.current) return'
assert old in s
new='''if (!audio) return
    if (isLoadingRef.current) {
      if (Date.now() - lastPlayRequestAtRef.current < DOUBLE_TAP_GRACE_MS) return
      pendingPauseRef.current = !pendingPauseRef.current
      setIsPlaying(!pendingPauseRef.current)
      return
    }'''
s=s.replace(old,new,1)
assert 'const onPlaying = () => {' in s
s=s.replace('const onPlaying = () => {','''const onPlaying = () => {
      if (pendingPauseRef.current) {
        pendingPauseRef.current = false
        audio.pause()
        setIsPlaying(false)
        setIsBuffering(false)
        return
      }''',1)
write(p,s)
write('e2e/mobile-390-ux.spec.js', '''// Mobile 390px UX gate (v1.2.53): overflow, bottom-nav fit, tap targets, clipped text.
import { test, expect } from '@playwright/test'
const ROUTES = ['/', '/search', '/library', '/settings']
test.describe('mobile 390 UX gate', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  for (const route of ROUTES) {
    test(route + ' no horizontal overflow at 390px', async ({ page }) => {
      await page.goto(route)
      await expect(page.locator('main')).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, 'horizontal overflow on ' + route).toBeLessThanOrEqual(1)
    })
  }
  test('bottom nav fits, tap targets and text not clipped', async ({ page }) => {
    await page.goto('/')
    const nav = page.locator('.bottom-nav')
    await expect(nav).toBeVisible()
    const box = await nav.boundingBox()
    expect(box).not.toBeNull()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(391)
    expect(box.y + box.height).toBeLessThanOrEqual(845)
    const links = nav.locator('a, button')
    const count = await links.count()
    expect(count).toBeGreaterThanOrEqual(3)
    for (let i = 0; i < count; i++) {
      const b = await links.nth(i).boundingBox()
      if (!b) continue
      expect(b.height, 'tap target height').toBeGreaterThanOrEqual(40)
      expect(b.width, 'tap target width').toBeGreaterThanOrEqual(40)
    }
    const clipped = await nav.evaluate((el) => Array.from(el.querySelectorAll('*')).filter((n) => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflow === 'visible').length)
    expect(clipped, 'clipped nav text nodes').toBe(0)
  })
})
''')
p='playwright.config.js'; s=read(p)
if 'mobile-390-ux' not in s:
    s=re.sub(r"(permanent-gate[^\n]*\n)", r"\1      '**/mobile-390-ux.spec.js',\n", s, count=1)
    write(p,s)
print('guest mobile match:', 'mobile-390-ux' in read(p))
write('src/player/__tests__/playerPauseBuffering.test.js', '''// Pause-during-buffering regression (v1.2.53) source-contract gate.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
const src = readFileSync(new URL('../PlayerContext.jsx', import.meta.url), 'utf8')
describe('pause during buffering gate', () => {
  it('records pending pause while loading outside grace', () => {
    expect(src).toContain('pendingPauseRef.current = !pendingPauseRef.current')
  })
  it('applies pending pause in onPlaying', () => {
    const onPlaying = src.slice(src.indexOf('const onPlaying'))
    expect(onPlaying).toContain('pendingPauseRef.current = false')
    expect(onPlaying).toContain('audio.pause()')
  })
  it('keeps double-tap grace', () => {
    expect(src).toContain('DOUBLE_TAP_GRACE_MS')
  })
})
''')
subprocess.run(['npm','version','1.2.53','--no-git-tag-version'],check=False)
p='docs/deployment-cross-check.json'; write(p, read(p).replace('1.2.52','1.2.53'))
p='CHANGELOG.md'; s=read(p)
entry='''## [1.2.53] - 19 Dec 2026
- Deploy #27 PageSpeed gate fix: preview SEO assertions check every SEO audit except platform-noindex is-crawlable (production categories:seo=1 unchanged); Edge Functions allow Cloudflare preview origins for CORS.
- Pause during buffering/loading records pending-pause intent, applied on playing (playerPauseBuffering regression).
- Mobile 390px UX gate in CI E2E (e2e/mobile-390-ux.spec.js): overflow, bottom-nav fit, tap targets, clipped text.
- CAPTCHA disabled both sides by Sathiya approval; login PASS admin 12/12 parent-verified. Security Scan remains disabled at his order.

'''
if '1.2.53' not in s:
    i=s.find('## ['); s=s[:i]+entry+s[i:] if i>=0 else entry+s; write(p,s)
for p in ['docs/6docs/02-TRD.md','docs/6docs/06-Implementation-Plan.md']:
    s=read(p)
    if '1.2.53' not in s: write(p, s.rstrip()+'\n\n- v1.2.53 (19 Dec 2026): PageSpeed preview SEO audits, preview-origin CORS, pause-during-buffering pending intent + test, mobile 390 UX E2E gate.\n')
print('DONE')

p='src/player/PlayerContext.jsx'; s=read(p)
s=s.replace('setIsPlaying(!pendingPauseRef.current)\n    }','setIsPlaying(!pendingPauseRef.current)\n      return undefined\n    }',1)
s=s.replace('setIsBuffering(false)\n      }','setIsBuffering(false)\n        return undefined\n      }',1)
write(p,s); print('returns fixed')

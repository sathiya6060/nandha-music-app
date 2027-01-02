// Protection gates — all places (owner, 17 Dec 2026): indha mari
// E2E cover + protection gate all possible all place. Each gate
// below was a live gap found by the 17 Dec full-cover audit
// (91 check, 12 gap): search live-type, footer/press CLS, img alt.
// A regression in any of them fails CI before merge.
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const read = (p) => readFileSync(path.join(root, p), 'utf8')

function jsxFiles(dir) {
  const out = []
  for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (e.isDirectory() && e.name !== '__tests__') out.push(...jsxFiles(`${dir}/${e.name}`))
    else if (e.name.endsWith('.jsx')) out.push(`${dir}/${e.name}`)
  }
  return out
}

describe('protection gates (all places)', () => {
  it('every JSX <img> carries an alt attribute', () => {
    const offenders = []
    for (const file of jsxFiles('src')) {
      const src = read(file)
      // Up to '/>' — a plain [^>]* stops inside onError arrow fns.
      for (const m of src.matchAll(/<img\b[\s\S]*?\/>/g)) {
        if (!/\balt\s*=/.test(m[0])) offenders.push(`${file}: ${m[0].slice(0, 80)}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('search is live-as-you-type: onChange + debounce <=300ms, no Enter/form gate', () => {
    const search = read('src/pages/Search.jsx')
    const debounce = Number(search.match(/DEBOUNCE_MS\s*=\s*(\d+)/)?.[1])
    expect(debounce).toBeGreaterThan(0)
    expect(debounce).toBeLessThanOrEqual(300)
    expect(search).toContain('onChange={(e) => changeQuery(e.target.value)}')
    expect(search).not.toContain('<form')
    expect(search).not.toMatch(/onKeyDown.*Enter/)
  })

  it('CLS reserves stay: main viewport, home loading panel, EPK aspect, consent pre-paint', () => {
    const css = read('src/styles/theme.css')
    expect(css).toMatch(/\.main \{[^}]*min-height: 100svh;/s)
    expect(css).toContain('.home-loading-panel { min-height: 2050px; }')
    expect(read('src/App.jsx')).toContain("minHeight: isHomeRoute ? 'calc(100dvh + 2050px)' : 'calc(100dvh + 180px)'")
    expect(css).toMatch(/\.epk-photo \{ aspect-ratio: 1;/)
    const consent = read('src/components/ConsentBanner.jsx')
    // Height must publish before paint or the footer shifts.
    expect(consent).toContain('useLayoutEffect')
    expect(consent).toMatch(/useLayoutEffect\(\(\) => \{\s*\n\s*const el = bannerRef\.current/)
  })


  it('consent reserve is pre-paint: CSS default + sync head script + explicit 0px', () => {
    const css = read('src/styles/theme.css')
    expect(css).toMatch(/--consent-banner-h: 122px;/)
    expect(css).toMatch(/@media \(min-width: 640px\) \{\s*:root \{ --consent-banner-h: 84px; \}/)
    const html = read('index.html')
    expect(html).toContain('<script src="/consent-reserve.js"></script>')
    expect(read('public/consent-reserve.js')).toContain("localStorage.getItem('nandha-consent')")
    const consent = read('src/components/ConsentBanner.jsx')
    expect(consent).toContain("setProperty('--consent-banner-h', '0px')")
    expect(consent).not.toContain("removeProperty('--consent-banner-h')")
  })

  it('topbar search is live on /search: debounced ?q= write, no Enter needed', () => {
    const topbar = read('src/components/TopBar.jsx')
    expect(topbar).toContain("location.pathname !== '/search'")
    expect(topbar).toMatch(/\}, 300\)/)
    expect(topbar).toContain("{ replace: true }")
  })

  it('tap targets stay >=44px: tap-link, settings links, mailto links', () => {
    const css = read('src/styles/theme.css')
    expect(css).toMatch(/\.tap-link \{[^}]*min-height: 44px;/s)
    expect(css).toMatch(/\.settings-links a \{[^}]*min-height: 44px;/s)
    expect(css).toMatch(/a\[href\^="mailto:"\] \{[^}]*min-height: 44px;/s)
  })

  it('discover + playlists covers carry meaningful alt text', () => {
    expect(read('src/pages/Discover.jsx')).toContain('alt={`${title} cover`}')
    expect(read('src/pages/Playlists.jsx')).toContain('alt={`${localizedTitle(p, lang)} cover`}')
  })

  it('Lighthouse CLS budget <=0.08 and press route measured', () => {
    const lh = read('lighthouserc.cjs')
    const budget = Number(lh.match(/'cumulative-layout-shift': \['error', \{ maxNumericValue: ([\d.]+) \}\]/)?.[1])
    expect(budget).toBeGreaterThan(0)
    expect(budget).toBeLessThanOrEqual(0.08)
    expect(lh).toContain('http://localhost:4173/epk')
  })
})

describe('Lighthouse CI runs on PRs (never skipped behind check)', () => {
  it('ci.yml lighthouse job has no needs: check gate', () => {
    const ci = read('.github/workflows/ci.yml')
    expect(ci).toContain('pull_request:')
    expect(ci).toContain('name: lighthouse (mobile, Slow 4G)')
    expect(ci).not.toMatch(/lighthouse:[\s\S]*?needs: check/)
  })
})

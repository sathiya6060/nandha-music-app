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
    expect(css).toContain('.home-loading-panel { min-height: 720px; }')
    expect(css).toMatch(/\.epk-photo \{ aspect-ratio: 1;/)
    const consent = read('src/components/ConsentBanner.jsx')
    // Height must publish before paint or the footer shifts.
    expect(consent).toContain('useLayoutEffect')
    expect(consent).toMatch(/useLayoutEffect\(\(\) => \{\s*\n\s*const el = bannerRef\.current/)
  })

  it('Lighthouse CLS budget <=0.08 and press route measured', () => {
    const lh = read('lighthouserc.cjs')
    const budget = Number(lh.match(/'cumulative-layout-shift': \['error', \{ maxNumericValue: ([\d.]+) \}\]/)?.[1])
    expect(budget).toBeGreaterThan(0)
    expect(budget).toBeLessThanOrEqual(0.08)
    expect(lh).toContain('http://localhost:4173/epk')
  })
})

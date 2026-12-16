import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const home = readFileSync(new URL('../Home.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../../styles/theme.css', import.meta.url), 'utf8')
const lh = readFileSync(new URL('../../../lighthouserc.cjs', import.meta.url), 'utf8')

describe('home CLS reserve (v1.2.37)', () => {
  it('loading state renders the real static shell, not a short skeleton', () => {
    const loading = home.slice(home.indexOf('if (isLoading)'), home.indexOf('H13: a failed tracks'))
    expect(loading).toContain('<StreakHero />')
    expect(loading).toContain('home-tabs')
    expect(loading).toContain('home-loading-panel')
    expect(loading).toContain("t('home.greeting')")
  })
  it('panel height is reserved in CSS', () => {
    expect(css).toMatch(/\.home-loading-panel \{ min-height: 720px; \}/)
    expect(css).toContain('.home-loading-panel__sotd')
    expect(css).toContain('.home-loading-panel__mixes')
  })
  it('lighthouse CLS budget stays ratcheted', () => {
    expect(lh).toContain("'cumulative-layout-shift': ['error', { maxNumericValue: 0.08 }]")
  })
})

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const home = readFileSync(new URL('../Home.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL('../../styles/theme.css', import.meta.url), 'utf8')
const lh = readFileSync(new URL('../../../lighthouserc.cjs', import.meta.url), 'utf8')
const fontsCss = readFileSync(new URL('../../styles/fonts.css', import.meta.url), 'utf8')
const indexHtml = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8'); const app = readFileSync(new URL('../../App.jsx', import.meta.url), 'utf8')

describe('home CLS reserve (v1.2.37)', () => { it('lazy fallback reserves the Home panel while retaining other routes viewport height', () => {
    expect(app).toContain("style={isHomeRoute ? undefined : { minHeight: '100dvh' }}")
    expect(css).toContain('.home-route-fallback { min-height: calc(100dvh + var(--home-loading-panel-min-height)); }')
  })
  it('loading state renders the real static shell, not a short skeleton', () => {
    const loading = home.slice(home.indexOf('if (isLoading)'), home.indexOf('H13: a failed tracks'))
    expect(loading).toContain('<StreakHero />')
    expect(loading).toContain('home-tabs')
    expect(loading).toContain('home-loading-panel')
    expect(loading).toContain('announcement-slot')
    expect(loading).toContain('home-loading-panel__dailymix')
    expect(loading).toContain('home-loading-panel__daypart')
    expect(loading).toContain('home-loading-panel__newreleases')
    expect(loading).toContain('home-loading-panel__genre')
    expect(loading).toContain('home-loading-panel__artist')
    expect(loading).toContain("t('home.greeting')")
  })

  it('panel height is reserved in CSS', () => {
    expect(css).toContain('--home-loading-panel-min-height: 2050px;')
    expect(css).toContain('.home-loading-panel { min-height: var(--home-loading-panel-min-height); }')
    expect(css).toContain('.home-route-fallback { min-height: calc(100dvh + var(--home-loading-panel-min-height)); }')
    expect(app).toContain("className={isHomeRoute ? 'home-route-fallback' : undefined}")
    expect(css).toContain('.home-loading-panel__sotd')
    expect(css).toContain('.home-loading-panel__mixes')
    expect(css).toContain('.announcement-slot { min-height: 80px; }')
    expect(css).toContain('.topbar__auth { min-width: 168px;')
    expect(css).toContain('.home-loading-panel__daypart { min-height: 300px;')
    expect(css).toContain('.home-loading-panel__genre { min-height: 120px;')
    expect(css).toContain('.home-loading-panel__artist { min-height: 230px;')
    expect(css).toContain('.home-loading-panel__sotd { min-height: 230px;')
    expect(css).toContain('min-height: 296px')
    expect(css).toContain("'Noto Sans Tamil Fallback'")
    expect(fontsCss).toContain('size-adjust: 107.64%')
    expect(indexHtml).toContain('/fonts/noto-sans-tamil-latin.woff2')
  })

  it('lighthouse CLS budget stays ratcheted', () => {
    expect(lh).toContain("'cumulative-layout-shift': ['error', { maxNumericValue: 0.08 }]")
  })
})

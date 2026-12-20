import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p) => readFileSync(p, 'utf8')

describe('cover gate async CLS contract (deploy #40)', () => {
  it('CI enforces CLS budget, not annotation only', () => {
    const cover = read('e2e/live-cover.spec.js')
    expect(cover).not.toContain('if (LIVE) expect(a.cls')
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
  it('reports shift sources and geometry when the budget fails', () => {
    const cover = read('e2e/live-cover.spec.js')
    expect(cover).toContain('layout-shift sources:')
    expect(cover).toContain('topbarGeometry')
    expect(cover).toContain('layout geometry:')
  })
  it('reserves the auth captcha slot at its loading height', () => {
    const css = read('src/styles/theme.css')
    expect(css).toContain('.auth-captcha-slot { height: 186px; box-sizing: border-box; }')
  })
  it('keeps the artist skeleton geometry stable', () => {
    const css = read('src/styles/theme.css')
    expect(css).toContain('main { min-height: 100dvh; }')
    expect(css).toContain('.detail-head { min-height: 160px; }')
    expect(css).toContain('.app-footer { min-height: 95px; }')
  })
})

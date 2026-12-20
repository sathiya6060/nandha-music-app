import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = new URL('../../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

describe('footer never moves into view while content loads (deploy #40: 0.2338 on /artist)', () => {
  it('footer is invisible until initial queries finish and while the lazy-route skeleton shows', () => {
    const footer = read('src/components/Footer.jsx')
    const css = read('src/styles/theme.css')
    const app = read('src/App.jsx')
    expect(footer).toContain('useIsFetching')
    expect(footer).toContain('data-ready')
    expect(css).toContain('.app-footer[data-ready="false"] { visibility: hidden; }')
    expect(css).toContain('[data-route-loading]) .app-footer { visibility: hidden; }')
    expect(app).toContain('data-route-loading=""')
  })
})

describe('cover gate layout-shift diagnostics and reserves', () => {
  it('reports layout-shift sources and page geometry on signup and artist routes', () => {
    const spec = read('e2e/live-cover.spec.js')
    expect(spec).toContain('window.__layoutShifts = []')
    expect(spec).toContain('previousRect')
    expect(spec).toContain('currentRect')
    expect(spec).toContain("['/signup', '/artist'].includes(route)")
    expect(spec).toContain('geometry: a.geometry, chrome: a.chrome, layoutShifts: a.layoutShifts')
    expect(spec).toContain('pathOf')
  })

  it('reserves the auth loading form and Turnstile slot before they render', () => {
    const login = read('src/pages/Login.jsx')
    const css = read('src/styles/theme.css')
    expect(login).toContain('auth-loading__form')
    expect(login).toContain('auth-captcha-slot')
    expect(login).toContain('const showCaptchaRequired = !settingsLoading && captchaBlocked')
    expect(login).toContain('auth-loading__captcha-note')
    expect(css).toContain('.auth-captcha-slot { height: 186px; box-sizing: border-box; }')
  })

  it('uses an artist-shaped loading skeleton with a reserved detail header', () => {
    const app = read('src/App.jsx')
    const artist = read('src/pages/Artist.jsx')
    const states = read('src/components/DetailStates.jsx')
    expect(app).toContain('if (isArtistRoute) return <ArtistLoading />')
    expect(artist).toContain('return <ArtistLoading />')
    expect(states).toContain('artist-loading__cover')
    expect(states).toContain('artist-loading__tracks')
    expect(states).toContain('artist-loading__albums')
  })
  it('CI enforces CLS budget with delayed mock like preview (deploy #40)', () => {
    const cover = read('e2e/live-cover.spec.js')
    expect(cover).not.toContain('if (LIVE) expect(a.cls')
    expect(cover).toMatch(/toBeLessThanOrEqual\(/)
    expect(cover).toContain('320px')
    const mock = read('e2e/mock-backend.js')
    expect(mock).toContain('RESPONSE_DELAYS')
    expect(mock).toContain('siteSettings: 700')
    expect(mock).toContain('delayedFulfill')
  })
  it('async layout reserves exist (deploy #40)', () => {
    const css = read('src/styles/theme.css')
    expect(css).toContain('.topbar__actions{min-width:314px}')
    expect(css).toContain('.app-footer{min-height:124px}')
    expect(css).toContain('.page-head{min-height:212px}'); expect(css).toContain('.main{min-height:calc(100dvh + 153px)}')
    expect(read('src/pages/Login.jsx')).toContain('siteSettings.isFetching')
  })
})

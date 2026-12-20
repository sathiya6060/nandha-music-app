import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = new URL('../../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

describe('cover gate layout-shift diagnostics and reserves', () => {
  it('reports layout-shift sources and page geometry on signup and artist routes', () => {
    const spec = read('e2e/live-cover.spec.js')
    expect(spec).toContain('window.__layoutShifts = []')
    expect(spec).toContain('previousRect')
    expect(spec).toContain('currentRect')
    expect(spec).toContain("['/signup', '/artist'].includes(route)")
    expect(spec).toContain('geometry: a.geometry, layoutShifts: a.layoutShifts')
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
})

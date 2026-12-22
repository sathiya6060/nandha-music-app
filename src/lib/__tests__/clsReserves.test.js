import {describe,it,expect} from 'vitest'
import {readFileSync} from 'node:fs'
describe('CLS source reserves (deploy #34)',()=>{
 it('captcha hidden while settings load, submit blocked',()=>{const s=readFileSync('src/pages/Login.jsx','utf8');expect(s).toContain('settingsLoading');expect(s).toContain('captchaBlocked = settingsLoading')})
 it('topbar/footer/discover reserves present',()=>{const c=readFileSync('src/styles/theme.css','utf8');expect(c).toContain('cls-source-reserve');expect(c).toContain('.topbar__actions{min-width:314px');expect(c).toContain('.app-footer{min-height:124px')})
})
it('locks topbar actions/auth height, 100dvh main, discover and detail reserves (deploy #35)',()=>{const c=readFileSync('src/styles/theme.css','utf8');expect(c).toContain('min-height: 100dvh');expect(c).toContain('.topbar .topbar__actions{height:44px');expect(c).toContain('.topbar__auth{height:44px');expect(c).toContain('.detail-head{min-height:184px')})
it('matches LoadingFallback top margin to 12px and reserves auth-captcha-slot',()=>{const a=readFileSync('src/App.jsx','utf8');const c=readFileSync('src/styles/theme.css','utf8');const l=readFileSync('src/pages/Login.jsx','utf8');expect(a).toContain('marginTop: 12');expect(c).toContain('.auth-captcha-slot');expect(l).toContain('auth-captcha-slot')})

it('offsets main bottom padding on LoadingFallback so main does not shrink',()=>{const c=readFileSync('src/styles/theme.css','utf8');expect(c).toContain('margin-bottom: -180px')})

it('prevents main margin-collapse without altering visual height and reserves 186px captcha slot',()=>{const c=readFileSync('src/styles/theme.css','utf8');expect(c).toContain('padding-top: 1px; margin-top: -1px;');expect(c).toContain('.auth-captcha-slot { height: 186px; box-sizing: border-box; }')})

describe('deploy43 cls sources', () => { it('reserves apply', () => { const css=readFileSync('src/styles/theme.css','utf8'); const login=readFileSync('src/pages/Login.jsx','utf8'); expect(css).not.toContain('.topbar.topbar__actions'); expect(css).toContain('.detail-head{min-height:184px}'); expect(css).toContain('topbar__auth-loading .btn-primary'); expect(login).toContain('style={authLoadingStyles.captchaSlot}'); expect(login).not.toContain('turnstileSiteKey ? styles.captchaSlot'); }) })

describe('deploy44 inline reserves', () => {
  it('topbar inline nowrap without forcing desktop height to 61px', () => {
    const tb = readFileSync('src/components/TopBar.jsx', 'utf8')
    expect(tb).toContain("flexWrap:'nowrap'")
    expect(tb).not.toContain('minHeight:61')
  })

  it('discover and mix loading skeletons reserve full layout height', () => {
    const disc = readFileSync('src/pages/Discover.jsx', 'utf8')
    const mix = readFileSync('src/pages/MixPage.jsx', 'utf8').replace(/\r\n/g, '\n')
    expect(disc).toContain('className="discover-feed"')
    expect(mix).toContain('className="mix-hero')
    expect(mix).toContain('className="list-stack"')
  })
})

it('aliases stay on request origin in _middleware and MixPage keeps page-head as child 0', async () => {
  const { onRequest } = await import('../../../functions/_middleware.js')
  const signupRes = await onRequest({ request: new Request('https://gate-preview.nandhamusic.pages.dev/signup'), env: {} })
  expect(signupRes.status).toBe(301)
  expect(signupRes.headers.get('location')).toBe('https://gate-preview.nandhamusic.pages.dev/login?mode=signup')
  const artistRes = await onRequest({ request: new Request('https://gate-preview.nandhamusic.pages.dev/artist'), env: {} })
  expect(artistRes.status).toBe(301)
  expect(artistRes.headers.get('location')).toBe('https://gate-preview.nandhamusic.pages.dev/discover')
  const mix = readFileSync('src/pages/MixPage.jsx', 'utf8').replace(/\r\n/g, '\n')
  expect(mix).toContain('<div aria-busy="true">\n        <div className="page-head">')
  const css = readFileSync('src/styles/theme.css', 'utf8')
  expect(css).toContain('scroll-padding-top: var(--topbar-h, 60px)')
})

it('artist/epk async reserves (live CLS 21 Dec 2026)', () => {
  const css = readFileSync('src/styles/theme.css', 'utf8')
  expect(css).toContain('.artist-loading .detail-head{min-height:455px}')
  expect(css).toContain('.epk-tracks{min-height:287px}')
  expect(readFileSync('src/components/DetailStates.jsx', 'utf8')).toContain('artist-loading__about')
  expect(readFileSync('src/pages/EPK.jsx', 'utf8')).toContain('epk-tracks')
})

it('update/session banners are fixed overlay, never in-flow (CLS gate, no relax)', () => {
  const css = readFileSync('src/styles/theme.css', 'utf8')
  const app = readFileSync('src/App.jsx', 'utf8')
  const stack = css.match(/\.banner-stack\s*\{([^}]*)\}/)?.[1] || ''
  expect(stack).toContain('position: fixed')
  expect(stack).toContain('top: 0')
  expect(app.match(/className="banner-stack"/g)?.length).toBe(2)
  const live = readFileSync('e2e/live-cover.spec.js', 'utf8')
  expect(live).toContain('const CLS_BUDGET = 0.05')
})

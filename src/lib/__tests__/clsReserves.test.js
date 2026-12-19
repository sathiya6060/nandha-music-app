import {describe,it,expect} from 'vitest'
import {readFileSync} from 'node:fs'
describe('CLS source reserves (deploy #34)',()=>{
 it('captcha hidden while settings load, submit blocked',()=>{const s=readFileSync('src/pages/Login.jsx','utf8');expect(s).toContain('settingsLoading');expect(s).toContain('captchaBlocked = settingsLoading')})
 it('topbar/footer/discover reserves present',()=>{const c=readFileSync('src/styles/theme.css','utf8');expect(c).toContain('cls-source-reserve');expect(c).toContain('.topbar__actions{min-width:272px');expect(c).toContain('.app-footer{min-height:95px')})
})
it('locks topbar actions/auth height, 100dvh main, discover and detail reserves (deploy #35)',()=>{const c=readFileSync('src/styles/theme.css','utf8');expect(c).toContain('min-height: 100dvh');expect(c).toContain('.topbar__actions{height:44px');expect(c).toContain('.topbar__auth{height:44px');expect(c).toContain('.detail-head{min-height:160px')})
it('matches Discover top margin to LoadingFallback and reserves auth-captcha-slot',()=>{const d=readFileSync('src/pages/Discover.jsx','utf8');const c=readFileSync('src/styles/theme.css','utf8');const l=readFileSync('src/pages/Login.jsx','utf8');expect(d).toContain('20px 0 12px');expect(c).toContain('.auth-captcha-slot');expect(l).toContain('auth-captcha-slot')})

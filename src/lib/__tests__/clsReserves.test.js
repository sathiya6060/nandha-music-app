import {describe,it,expect} from 'vitest'
import {readFileSync} from 'node:fs'
describe('CLS source reserves (deploy #34)',()=>{
 it('captcha hidden while settings load, submit blocked',()=>{const s=readFileSync('src/pages/Login.jsx','utf8');expect(s).toContain('settingsLoading');expect(s).toContain('captchaBlocked = settingsLoading')})
 it('topbar/footer/discover reserves present',()=>{const c=readFileSync('src/styles/theme.css','utf8');expect(c).toContain('cls-source-reserve');expect(c).toContain('.topbar__actions{min-width:272px');expect(c).toContain('.app-footer{min-height:107px')})
})

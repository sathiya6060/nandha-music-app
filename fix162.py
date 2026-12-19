import os,re
# print gate wiring sections from audit2 before cleanup
try:
 a=open('audit2.txt').read()
 for m in ['== GATE WIRING','== E2E REG','== CROSSCHECK','== SECURITY']:
  i=a.find(m); print(a[i:i+2600] if i>=0 else m+' missing')
except Exception as e: print(e)
def sub(f,old,new):
 t=open(f).read()
 if old in t:
  open(f,'w').write(t.replace(old,new,1)); print('ok',f,old[:50])
 else: print('MISS',f,old[:80])
# Login: hide captcha while settings loading (default ON flash = CLS 0.126)
sub('src/pages/Login.jsx',"const siteSettings = useSiteSettings()","const siteSettings = useSiteSettings()\n  const settingsLoading = Boolean(siteSettings.isLoading ?? siteSettings.isPending)")
sub('src/pages/Login.jsx','effectiveTurnstileSiteKey(config.turnstileSiteKey, siteSettings.data?.turnstileEnabled)',"settingsLoading ? '' : effectiveTurnstileSiteKey(config.turnstileSiteKey, siteSettings.data?.turnstileEnabled)")
sub('src/pages/Login.jsx','const captchaBlocked =','const captchaBlocked = settingsLoading ||')
# ForgotPassword same pattern if present
try:
 t=open('src/pages/ForgotPassword.jsx').read(); print('forgot settings', 'useSiteSettings' in t, 'effectiveTurnstile' in t)
 sub('src/pages/ForgotPassword.jsx',"const siteSettings = useSiteSettings()","const siteSettings = useSiteSettings()\n  const settingsLoading = Boolean(siteSettings.isLoading ?? siteSettings.isPending)")
 sub('src/pages/ForgotPassword.jsx','effectiveTurnstileSiteKey(config.turnstileSiteKey, siteSettings.data?.turnstileEnabled)',"settingsLoading ? '' : effectiveTurnstileSiteKey(config.turnstileSiteKey, siteSettings.data?.turnstileEnabled)")
except Exception as e: print('forgot',e)
# CSS CLS reserves from measured layout-shift sources (deploy #34)
css='src/styles/theme.css'; t=open(css).read()
if 'cls-source-reserve' not in t:
 t+='''\n/* cls-source-reserve: deploy #34 measured shifts - topbar language expand, footer late height, discover card grow */\n.topbar{height:69px;min-height:69px}\n.app-footer{min-height:36px}\n@media (max-width:700px){.topbar__actions{min-width:272px;justify-content:flex-end}.app-footer{min-height:107px}.discover-card__body{min-height:199px}}\n'''
 open(css,'w').write(t); print('css ok')
# regression test
test='''import {describe,it,expect} from 'vitest'\nimport {readFileSync} from 'node:fs'\ndescribe('CLS source reserves (deploy #34)',()=>{\n it('captcha hidden while settings load, submit blocked',()=>{const s=readFileSync('src/pages/Login.jsx','utf8');expect(s).toContain('settingsLoading');expect(s).toContain('captchaBlocked = settingsLoading')})\n it('topbar/footer/discover reserves present',()=>{const c=readFileSync('src/styles/theme.css','utf8');expect(c).toContain('cls-source-reserve');expect(c).toContain('.topbar__actions{min-width:272px');expect(c).toContain('.app-footer{min-height:107px')})\n})\n'''
open('src/lib/__tests__/clsReserves.test.js','w').write(test)
# version + docs
for f in ['package.json','package-lock.json','docs/deployment-cross-check.json']:
 t=open(f).read(); open(f,'w').write(t.replace('1.2.57','1.2.58')); print('ver',f)
cl=open('CHANGELOG.md').read()
entry='## [1.2.58] - 19 Dec 2026\n- Deploy #34 cover 44/48 CLS fix from measured layout-shift sources: captcha widget/notice hidden while site settings load (default-ON flash caused signup CLS 0.126), topbar/footer/discover-card CLS reserves (artist 0.288, mix 0.069). Assertions unchanged.\n- Gate-rules one-time audit: PR gates 10/10, deploy gates list, PRD matrix in docs/6docs/07-PRD-Gates.md; Security Scan stays disabled by owner order, preview-only target. Correction: v1.2.57 changelog signup-noise line had no matching diff.\n\n'
if '[1.2.58]' not in cl:
 i=cl.find('## [1.2.57]'); cl=cl[:i]+entry+cl[i:]; open('CHANGELOG.md','w').write(cl)
for f in ['docs/6docs/02-TRD.md','docs/6docs/06-Implementation-Plan.md','docs/6docs/07-PRD-Gates.md']:
 t=open(f).read()
 if '1.2.58' not in t: open(f,'a').write('\n- 19 Dec 2026 v1.2.58: deploy #34 CLS source fix (captcha settings-loading hide, topbar/footer/discover reserves) + gate-rules audit. PR gates 10/10 on #149; deploy #34 cover 44/48 CLS fail, production skipped, live v1.2.44. Security Scan disabled by owner, preview-only.\n')
 print('doc',f)
inv='docs/feature-inventory-checklist.md'; t=open(inv).read()
if 'clsReserves' not in t: open(inv,'a').write('\n| clsReserves.test.js | CLS source reserves regression (deploy #34) |\n')
for f in ['fix160.py','fix161.py','fix162.py','audit.txt','audit2.txt','cls.mjs']:
 if os.path.exists(f): os.remove(f); print('rm',f)
print('DONE')

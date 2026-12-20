import pathlib
def ed(p, pairs):
    f=pathlib.Path(p); s=f.read_text()
    for a,b in pairs:
        print(p, a[:40], a in s); s=s.replace(a,b)
    f.write_text(s)
RS="style={{flexWrap:'nowrap',height:44,minHeight:44,alignItems:'center'}}"
ed('src/components/TopBar.jsx', [
 ('<header className="topbar">', '<header className="topbar" style={{minHeight:61}}>'),
 ('<div className="topbar__actions">', '<div className="topbar__actions" '+RS+'>'),
 ('<div className="topbar__auth topbar__auth-loading"', '<div className="topbar__auth topbar__auth-loading" '+RS),
 ('<div className="topbar__auth">', '<div className="topbar__auth" '+RS+'>'),
])
# footer + main + login slot height + discover
import glob, re
for p in glob.glob('src/**/*.jsx', recursive=True):
    s=pathlib.Path(p).read_text()
    if 'app-footer' in s: print('footer file', p)
    if 'discover-card__body' in s: print('discover file', p)
    if 'className="main"' in s: print('main file', p)
ed('src/pages/Login.jsx', [('captchaSlot: {', 'captchaSlot: { height: 186,')])
for p in ['package.json','package-lock.json','docs/deployment-cross-check.json']:
    ed(p, [('1.2.67','1.2.68')])
f=pathlib.Path('CHANGELOG.md'); s=f.read_text(); i=s.find('## [')
if '[1.2.68]' not in s: f.write_text(s[:i]+'## [1.2.68] - 20 Dec 2026\n- Deploy #44 CLS: inline reserve styles on topbar/actions/auth (CSS cascade was not applying on signup/artist), login captcha slot height 186 inline. Regression contract. Security Scan disabled preview-only.\n\n'+s[i:])
for p in ['docs/6docs/02-TRD.md','docs/6docs/06-Implementation-Plan.md','docs/6docs/07-PRD-Gates.md']:
    f=pathlib.Path(p); s=f.read_text()
    if 'v1.2.68' not in s: f.write_text(s+'\n- v1.2.68 (20 Dec 2026): inline CLS reserves topbar/auth/captcha.\n')
q=pathlib.Path('src/lib/__tests__/clsReserves.test.js'); t=q.read_text()
if 'deploy44' not in t:
    t+="\ndescribe('deploy44 inline reserves', () => { it('topbar inline nowrap', () => { const tb=readFileSync('src/components/TopBar.jsx','utf8'); expect(tb).toContain(\"flexWrap:'nowrap'\"); expect(tb).toContain('minHeight:61'); }) })\n"
    q.write_text(t)
pathlib.Path('fix186.py').unlink(missing_ok=True)
print('done')

import pathlib, re
def ed(p, fn):
    f=pathlib.Path(p); s=f.read_text(); s2=fn(s); f.write_text(s2); print(p, s!=s2)
def css(s):
    s=s.replace('.topbar.topbar__actions{', '.topbar__actions{')
    s=s.replace('.detail-head{min-height:160px}', '.detail-head{min-height:184px}')
    s=s.replace('.discover-card__body{height:200px}', '.discover-card__body{height:200px;min-height:200px}')
    if 'topbar__auth-loading .btn-primary' not in s:
        s=s.replace('/*cls-source-reserve*/', '.topbar__auth-loading .btn-primary{min-width:92px}.topbar__auth-loading .btn-ghost{min-width:84px}\n/*cls-source-reserve*/')
    return s
ed('src/styles/theme.css', css)
ed('src/pages/Login.jsx', lambda s: s.replace('style={config.turnstileSiteKey ? styles.captchaSlot : undefined}', 'style={styles.captchaSlot}'))
for p in ['package.json','package-lock.json','docs/deployment-cross-check.json']:
    ed(p, lambda s: s.replace('1.2.66','1.2.67'))
def ch(s):
    if '[1.2.67]' in s: return s
    i=s.find('## [')
    return s[:i]+'## [1.2.67] - 20 Dec 2026\n- Deploy #43 cover CLS source fix: topbar actions selector typo (.topbar.topbar__actions never matched) corrected so nowrap/44px reserve applies; auth loading skeleton min-width; detail-head reserve 184px; discover-card body min-height 200px; login captcha slot always reserved (was collapsing when CAPTCHA disabled, shifting submit). Regression contract in clsReserves. Security Scan stays disabled, preview-only.\n\n'+s[i:]
ed('CHANGELOG.md', ch)
for p in ['docs/6docs/02-TRD.md','docs/6docs/06-Implementation-Plan.md','docs/6docs/07-PRD-Gates.md']:
    ed(p, lambda s: s+('' if 'v1.2.67' in s else '\n- v1.2.67 (20 Dec 2026): deploy #43 CLS source fix (topbar selector, captcha slot, detail/discover reserves).\n'))
def ct(s):
    if 'deploy43' in s: return s
    return s+"""\ndescribe('deploy43 cls sources', () => { it('reserves apply', () => { const css=readFileSync('src/styles/theme.css','utf8'); const login=readFileSync('src/pages/Login.jsx','utf8'); expect(css).not.toContain('.topbar.topbar__actions'); expect(css).toContain('.detail-head{min-height:184px}'); expect(css).toContain('topbar__auth-loading .btn-primary'); expect(login).toContain('style={styles.captchaSlot}'); expect(login).not.toContain('turnstileSiteKey ? styles.captchaSlot'); }) })\n"""
# ensure imports exist in clsReserves
s=pathlib.Path('src/lib/__tests__/clsReserves.test.js').read_text(); print(s[:400])
ed('src/lib/__tests__/clsReserves.test.js', ct)
pathlib.Path('fix183.py').unlink(missing_ok=True)
print('done')

import re
L = 'e2e/live-cover.spec.js'
s = open(L).read()
s = s.replace('if (LIVE) expect(a.cls,', 'expect(a.cls,')
open(L, 'w').write(s)
print('cls enforced', 'if (LIVE) expect(a.cls' not in s)
C = 'src/lib/__tests__/coverGateLayoutContract.test.js'
c = open(C).read()
c = c.replace("expect(cover).not.toContain('if (LIVE) expect(value')", "expect(cover).not.toContain('if (LIVE) expect(a.cls')")
orig = '''  it('reports shift sources and geometry when the budget fails', () => {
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
'''
if 'layout-shift sources' not in c:
    c = c.rstrip()
    assert c.endswith('})')
    c = c[:-2] + orig + '})\n'
open(C, 'w').write(c)
print('contract restored')
G = 'src/pages/Login.jsx'
g = open(G).read()
out = []
for i, line in enumerate(g.splitlines(), 1):
    if 'auth-captcha-slot' in line:
        out.append(str(i) + ': ' + line.strip())
g2 = re.sub(r"className=\{[^}]*'auth-captcha-slot'[^}]*\}", 'className="auth-captcha-slot"', g)
g2 = re.sub(r"style=\{[^}]*styles\.captchaSlot[^}]*\}", 'style={styles.captchaSlot}', g2)
open(G, 'w').write(g2)
out.append('login slot changed=' + str(g2 != g))
open('inspect.txt', 'w').write('\n'.join(out))
print('fix178 done')

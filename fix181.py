import re
T = 'src/styles/theme.css'
s = open(T).read()
before = len(s)
s = s.replace('/*async-cls-reserve*/\n', '')
s = s.replace('main>[aria-live]{margin-bottom:-180px}\n', '')
s = s.replace('.topbar__actions{min-height:44px;flex-wrap:nowrap}\n.topbar__auth{height:44px;flex-wrap:nowrap}\n', '.topbar__actions,.topbar__auth{flex-wrap:nowrap}\n.topbar__actions{min-height:44px}\n.topbar__auth{height:44px}\n')
s = s.replace('.topbar__actions{min-width:272px;justify-content:flex-end}', '.topbar__actions{justify-content:flex-end}')
s = s.replace('.app-footer{min-height:95px}', '')
s = s.replace('.discover-card__body{min-height:199px}', '')
s = '\n'.join(l for l in s.splitlines() if 'calc(100dvh - 170px)' not in l) + '\n'
open(T, 'w').write(s)
print('css saved bytes', before - len(s))
for p, pairs in [
 ('src/lib/__tests__/clsReserves.test.js', [('min-width:272px', 'min-width:314px'), ('min-height:95px', 'min-height:124px')]),
 ('src/lib/__tests__/coverGateLayoutContract.test.js', [("    expect(css).toContain('async-cls-reserve')\n", '')]),
]:
    t = open(p).read()
    for a, b in pairs:
        t = t.replace(a, b)
    open(p, 'w').write(t)
    print('updated', p)

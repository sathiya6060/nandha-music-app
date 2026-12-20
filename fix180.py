import re
T = 'src/styles/theme.css'
s = open(T).read()
i = s.find('/* async-cls-reserve')
assert i > 0
s = s[:i].rstrip() + '\n'
s = re.sub(r'main\s*\{\s*min-height:\s*calc\(100dvh - 170px\);?\s*\}\n?', '', s)
block = ('/*async-cls-reserve*/\n'
'.topbar__actions{min-height:44px;flex-wrap:nowrap}\n'
'.topbar__auth{height:44px;flex-wrap:nowrap}\n'
'.discover-card__body{height:200px}\n'
'.discover-card__actions{min-height:168px}\n'
'.app-footer{min-height:124px}\n'
'main>[aria-live]{margin-bottom:-180px}\n'
'@media(max-width:700px){.page-head{min-height:212px}}\n'
'@media(min-width:361px) and (max-width:700px){.topbar__actions{min-width:314px}}\n')
open(T, 'w').write(s + block)
print('css trimmed, block bytes', len(block))

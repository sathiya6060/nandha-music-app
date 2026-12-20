import re
T = 'src/styles/theme.css'
s = open(T).read()
before = len(s)
s = s.replace('@media(max-width:700px){.page-head{min-height:212px}}\n@media(min-width:361px) and (max-width:700px){.topbar__actions{min-width:314px}}', '@media(min-width:361px) and (max-width:700px){.page-head{min-height:212px}.topbar__actions{min-width:314px}}')
s = s.replace('.discover-card__actions{min-height:168px}\n', '')
lines = s.splitlines()
comments = sorted([l for l in lines if l.strip().startswith('/*') and l.strip().endswith('*/')], key=len, reverse=True)[:4]
for c in comments:
    lines.remove(c)
s = '\n'.join(lines) + '\n'
open(T, 'w').write(s)
print('css saved bytes', before - len(s), 'comments removed', [len(c) for c in comments])

import os,subprocess
css='src/styles/theme.css'; t=open(css).read()
old='@media (max-width:700px){.topbar__actions{min-width:272px;justify-content:flex-end}.app-footer{min-height:107px}.discover-card__body{min-height:199px}}'
new='@media (max-width:700px){.app-footer{min-height:103px}.discover-card__body{min-height:199px}}@media (min-width:361px) and (max-width:700px){.topbar__actions{min-width:272px;justify-content:flex-end}}'
print('css old',old in t)
open(css,'w').write(t.replace(old,new))
# clsReserves test expects 107 -> update to 103
f='src/lib/__tests__/clsReserves.test.js'; t=open(f).read(); open(f,'w').write(t.replace('min-height:107px','min-height:103px'))
print(subprocess.run(['git','checkout','origin/main','--','e2e/visual-baselines'],capture_output=True,text=True).stderr)
os.remove('fix166.py')
print('DONE')

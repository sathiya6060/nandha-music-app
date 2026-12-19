import os,re,json,glob
def grep(pat,paths,ctx=0):
 print('==',pat)
 for f in paths:
  try: lines=open(f,errors='ignore').read().splitlines()
  except: continue
  for i,l in enumerate(lines):
   if re.search(pat,l):
    for j in range(max(0,i-ctx),min(len(lines),i+ctx+1)): print(f,j+1,lines[j][:200])
src=glob.glob('src/**/*.jsx',recursive=True)+glob.glob('src/**/*.js',recursive=True)+glob.glob('src/**/*.css',recursive=True)
grep('security check|topbar__notice|turnstileRequired|effectiveTurnstile',src,2)
grep('topbar__actions|topbar__auth|Language|language',src,1)
grep('discover-card|site-footer|footer',src,1)
grep('padding-top|margin-top|topbar-height|header-height',src,0)
print('== GATE WIRING')
wf=''
for f in glob.glob('.github/workflows/*.yml'): wf+=open(f).read()
pkg=open('package.json').read()
for f in sorted(glob.glob('scripts/*.mjs')+glob.glob('scripts/*.sh')):
 n=os.path.basename(f)
 print(n,'workflow' if n in wf else '-','pkg' if n in pkg else '-')
print('== E2E REG')
cfg=''
for f in glob.glob('playwright*.config.js'): cfg+=open(f).read()
for f in sorted(glob.glob('e2e/*.spec.js')):
 n=os.path.basename(f); print(n,'registered' if n in cfg else 'NOT-IN-CONFIG')
print('== CROSSCHECK COVERAGE')
d=json.load(open('docs/deployment-cross-check.json'))
print(d.keys())
c=d.get('coverage',{})
print(c.keys() if isinstance(c,dict) else type(c))
items=c.get('inventoryItems',[]) if isinstance(c,dict) else []
print('items',len(items))
from collections import Counter
print(Counter(str(x.get('status')) for x in items))
for x in items: print(x.get('id') or x.get('path') or x.get('name'),'|',x.get('status'))
print('== SECURITY WF TARGETS')
for f in glob.glob('.github/workflows/*.yml'):
 t=open(f).read()
 if 'zap' in t.lower() or 'security' in f:
  for l in t.splitlines():
   if 'pages.dev' in l or 'target' in l.lower(): print(f,l.strip()[:200])

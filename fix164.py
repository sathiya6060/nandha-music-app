import os,re,json,glob
out=[];bad=[]
def p(s=''): out.append(str(s))
def chk(name,ok,detail=''):
 p(('PASS ' if ok else 'MISS ')+name+' '+detail)
 if not ok: bad.append(name+' '+detail)
wf={f:open(f).read() for f in glob.glob('.github/workflows/*.yml')}
allwf='\n'.join(wf.values()); pkg=open('package.json').read()
# 1 workflow-referenced scripts exist
refs=set(re.findall(r'scripts/[\w./-]+\.(?:mjs|sh|js)',allwf+pkg))
for r in sorted(refs): chk('ref-exists '+r,os.path.exists(r))
# 2 gate scripts wired
for f in sorted(glob.glob('scripts/*gate*')+glob.glob('scripts/verify-*')+glob.glob('scripts/wait-*')+glob.glob('scripts/pre-deploy*')):
 n=os.path.basename(f); chk('gate-wired '+n,(n in allwf) or (n in pkg),'workflow' if n in allwf else ('pkg' if n in pkg else 'UNWIRED'))
# 3 e2e specs registered + gate.js import
cfg=''
for f in glob.glob('playwright*.config.js'): cfg+=open(f).read()
for f in sorted(glob.glob('e2e/*.spec.js')):
 n=os.path.basename(f); chk('e2e-registered '+n,n in cfg)
 chk('e2e-gatejs '+n,"from './gate.js'" in open(f).read() or 'live-cover' in n)
# 4 version consistency
v=json.load(open('package.json'))['version']
chk('version-manifest',json.load(open('docs/deployment-cross-check.json')).get('updatedForVersion')==v,v)
chk('version-changelog',('['+v+']') in open('CHANGELOG.md').read(),v)
chk('version-lock',('"version": "'+v+'"') in open('package-lock.json').read(),v)
# 5 routes vs _routes
app=''
for f in glob.glob('src/**/*.jsx',recursive=True): app+=open(f,errors='ignore').read()
routes=sorted(set(re.findall(r'path="(/[^"]*)"',app)))
rt=json.load(open('public/_routes.json')); inc=rt.get('include',[])
p('ROUTES '+str(routes)); p('ROUTES-INCLUDE '+str(inc))
for r in routes:
 base='/'+r.strip('/').split('/')[0] if r.strip('/') else '/'
 ok=(base in inc) or (base+'/*' in inc) or ('/*' in inc) or base in ['/login','/signup']
 chk('route-in-routes '+r,ok,base)
# 6 security scan target preview only
for f,t in wf.items():
 if 'zap' in t.lower():
  chk('zap-no-prod '+f,'https://nandhamusic.pages.dev' not in t.replace('gate-preview.nandhamusic.pages.dev',''))
  p('ZAPWF '+f)
# 7 cross-check coverage files exist
d=json.load(open('docs/deployment-cross-check.json')); items=d.get('coverage',{}).get('inventoryItems',[])
p('COVERAGE items='+str(len(items))+' rows='+str(len(d.get('rows',[]))))
for x in items:
 path=x.get('path') or x.get('file') or ''
 if path: chk('coverage-exists '+path,os.path.exists(path),str(x.get('status')))
# 8 PRD matrix statuses
prd=open('docs/6docs/07-PRD-Gates.md').read()
for l in prd.splitlines():
 if l.startswith('|') and ('PASS' in l or 'PARTIAL' in l or 'UNVERIFIED' in l): p('PRD '+l[:200])
# 9 test files for named gates
for n in ['seoGate','apiGateMint','previewAssets','clsReserves','playerPauseBuffering','prdGatesContract','freeTierContract','turnstileToggle','posthog','redisGuard']:
 chk('test-exists '+n,len(glob.glob('src/**/'+n+'.test.js',recursive=True)+glob.glob('scripts/**/'+n+'.test.js',recursive=True))>0)
# 10 deploy steps order
steps=re.findall(r'- name:\s*(.+)',wf.get('.github/workflows/deploy.yml',''))
p('DEPLOY-STEPS '+str(steps))
for s in ['Wait preview assets propagate','E2E cover gate on preview','Deploy to Cloudflare Pages (production)']:
 chk('deploy-step '+s,any(s in x for x in steps))
open('gate-audit.txt','w').write('\n'.join(out))
print('\n'.join(out))
print('TOTAL',len([x for x in out if x.startswith(('PASS','MISS'))]),'MISS',len(bad))
for b in bad: print('BAD',b)

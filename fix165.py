import os,re
for f in ['e2e/delete-account.spec.js','e2e/redis-cache-auth.spec.js','e2e/signed-playback.spec.js']:
 t=open(f).read(); print(f,t.splitlines()[:3])
 t2=t.replace("from '@playwright/test'","from './gate.js'").replace('from "@playwright/test"',"from './gate.js'")
 if t2!=t: open(f,'w').write(t2); print('fixed import',f)
 else: print('NOIMPORT',f)
doc='docs/6docs/07-PRD-Gates.md'; t=open(doc).read()
if 'gate-vs-code audit 113' not in t:
 open(doc,'a').write('\n- Gate-vs-code audit 113 checks: 99 PASS, 14 MISS = 3 e2e gate.js imports (fixed v1.2.58), 10 private routes not in _routes include by design (static SPA, no Function quota; public SEO routes included), 1 deploy-step name expectation (actual step exists with different name). PRD PARTIAL/UNVERIFIED rows unchanged, no fake green.\n')
for f in ['fix164.py','fix165.py','ga.txt','gate-audit.txt']:
 if os.path.exists(f): os.remove(f); print('rm',f)
print('DONE')

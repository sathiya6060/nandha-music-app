import os,re,json,glob
out=[]
def p(s=''):
 out.append(str(s))
p('WORKFLOWS')
for f in sorted(glob.glob('.github/workflows/*.yml')):
 t=open(f).read()
 nm=re.search(r'^name:\s*(.+)',t,re.M)
 p(f+" | "+(nm.group(1) if nm else '?')+" | disabled_hint="+str('workflow_dispatch' not in t and 'schedule' not in t))
p('DEPLOY STEPS')
for l in open('.github/workflows/deploy.yml'):
 if '- name:' in l: p(l.strip())
p('CI JOBS/STEPS')
for l in open('.github/workflows/ci.yml'):
 if re.match(r'^  [a-z][\w-]*:\s*$',l) or '- name:' in l: p(l.rstrip())
p('SCRIPTS')
for f in sorted(glob.glob('scripts/*')): p(f)
p('E2E')
for f in sorted(glob.glob('e2e/*')): p(f)
p('PKG SCRIPTS')
p(json.dumps(json.load(open('package.json'))['scripts'],indent=0))
p('LIGHTHOUSE ASSERTS')
for f in ['lighthouserc.cjs','lighthouserc.pagespeed.cjs']:
 p(f); p(open(f).read()[:3000])
p('PRD GATES DOC')
try:
 for l in open('docs/6docs/07-PRD-Gates.md'):
  if l.startswith('#') or l.startswith('|'): p(l.rstrip()[:220])
except Exception as e: p(e)
p('CROSSCHECK')
d=json.load(open('docs/deployment-cross-check.json'))
p('updatedForVersion '+str(d.get('updatedForVersion')))
rows=d.get('rows',[])
p('rows '+str(len(rows)))
from collections import Counter
p(str(Counter(str(r.get('status')) for r in rows)))
for r in rows: p(str(r.get('id'))+' | '+str(r.get('status'))+' | '+str(r.get('title') or r.get('name'))[:90])
p('COVER CLS CODE')
for f in glob.glob('src/pages/*.jsx')+glob.glob('src/components/*.jsx'):
 t=open(f,errors='ignore').read()
 if any(k in t for k in ['Artist','Signup']): pass
open('audit.txt','w').write('\n'.join(out))
print('\n'.join(out[:120]))
print('AUDIT LINES',len(out))
cls='''import {chromium} from "@playwright/test";
const b=await chromium.launch();
for(const [route,w,h] of [["/signup",390,844],["/artist",390,844],["/artist",1280,800],["/mix/weekly-mix",390,844]]){
 const ctx=await b.newContext({viewport:{width:w,height:h}});const pg=await ctx.newPage();
 await pg.addInitScript(()=>{window.__s=[];new PerformanceObserver(l=>{for(const e of l.getEntries()){if(e.hadRecentInput)continue;window.__s.push({v:e.value,t:Math.round(e.startTime),src:(e.sources||[]).map(s=>({n:s.node?(s.node.tagName+"."+String(s.node.className).slice(0,60)+" "+String(s.node.textContent||"").trim().slice(0,50)):"?",p:s.previousRect,c:s.currentRect}))})}}).observe({type:"layout-shift",buffered:true})});
 await pg.goto("https://gate-preview.nandhamusic.pages.dev"+route,{waitUntil:"load"}).catch(e=>console.log(route,e.message));
 await pg.waitForTimeout(5000);
 const s=await pg.evaluate(()=>window.__s);
 console.log("ROUTE",route,w,"CLS",s.reduce((a,x)=>a+x.v,0).toFixed(3));
 for(const x of s) if(x.v>0.005) console.log(JSON.stringify(x));
 await ctx.close();}
await b.close();
'''
open('cls.mjs','w').write(cls)
print('cls.mjs written')

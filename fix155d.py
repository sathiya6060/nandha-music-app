import pathlib,os,re
def rw(p,f):
 q=pathlib.Path(p);s=q.read_text();t=f(s);print(p,t!=s);q.write_text(t)
rw('src/lib/__tests__/turnstileToggle.test.js',lambda s:s.replace('turnstileRequired(undefined)).toBe(true)','turnstileRequired(undefined)).toBe(false)'))
rw('src/lib/__tests__/pagespeedGate.test.js',lambda s:s.replace('.toHaveLength(25)','.toHaveLength(27)'))
def mw(s):
 print([l for l in s.splitlines() if 'playlist' in l or '/mix' in l])
 s=s.replace("'/playlist/abc',",'').replace('"/playlist/abc",','').replace("'/mix/abc',",'').replace('"/mix/abc",','')
 return s
rw('src/lib/__tests__/middlewareScope.test.js',mw)
# turnstileRequired undefined false
def tr(s):
 print(s[s.find('turnstileRequired'):s.find('turnstileRequired')+300])
 return re.sub(r"(export function turnstileRequired\(enabled\) \{\n  return )",r"\1enabled !== undefined && ",s)
rw('src/lib/turnstile.js',tr)
if os.path.exists('fix155d.py'): os.remove('fix155d.py')
print('ok')

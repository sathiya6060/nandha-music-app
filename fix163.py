import os
for f in ['src/pages/Login.jsx','src/pages/ForgotPassword.jsx']:
 t=open(f).read()
 old='const turnstileSiteKey = effectiveTurnstileSiteKey('
 new="const turnstileSiteKey = settingsLoading ? '' : effectiveTurnstileSiteKey("
 print(f, old in t, 'settingsLoading' in t)
 if old in t: open(f,'w').write(t.replace(old,new,1))
print(open('src/lib/__tests__/clsReserves.test.js').read())
os.remove('fix163.py')
print('DONE')

import pathlib, re
p=pathlib.Path('src/pages/Login.jsx'); s=p.read_text()
s2=re.sub(r'style=\{config\.turnstileSiteKey \? authLoadingStyles\.captchaSlot : [^}]+\}', 'style={authLoadingStyles.captchaSlot}', s)
print('login', s!=s2); p.write_text(s2)
q=pathlib.Path('src/lib/__tests__/clsReserves.test.js'); t=q.read_text(); t=t.replace('style={styles.captchaSlot}','style={authLoadingStyles.captchaSlot}'); q.write_text(t); print('contract updated')
pathlib.Path('fix184.py').unlink(missing_ok=True)

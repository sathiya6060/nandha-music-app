import pathlib,glob,os
for f in glob.glob('src/lib/__tests__/*turnstile*'):
 p=pathlib.Path(f);s=p.read_text();s=s.replace("expect(effectiveTurnstileSiteKey('key', undefined)).toBe('key')","expect(effectiveTurnstileSiteKey('key', undefined)).toBe('')");s=s.replace('ON / unset keeps the site key (login never breaks by default)','ON keeps the site key; unset (settings loading) hides widget, no flash');p.write_text(s);print(f)
for f in ['fix155b.py','fix155c.py']:
 if os.path.exists(f): os.remove(f)
print('ok')

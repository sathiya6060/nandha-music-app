import pathlib
for fp in pathlib.Path('supabase/functions').glob('*/index.ts'):
    s=fp.read_text()
    if 'isPreviewOrigin(origin)' in s:
        fp.write_text(s.replace('function isPreviewOrigin(origin)','function isPreviewOrigin(origin: string): boolean')); print('typed',fp)
for f in ['e2e/gaps-gate.spec.js','e2e/mobile-390-ux.spec.js']:
    p=pathlib.Path(f); s=p.read_text(); print(f, s.splitlines()[0])
    s=s.replace("from '@playwright/test'", "from './gate.js'")
    p.write_text(s)
print('gate.js head:')
print(pathlib.Path('e2e/gate.js').read_text()[:800])
for fp in pathlib.Path('.').rglob('*'):
    if fp.is_file() and fp.suffix in ('.js','.json','.md') and 'node_modules' not in str(fp):
        try: t=fp.read_text()
        except: continue
        if 'featureInventory' in t or 'feature-inventory' in t:
            print('INV',fp)
            for l in t.splitlines():
                if 'permanent-gate' in l or 'inventory' in l.lower(): print(' ',l.strip()[:200])
pathlib.Path('fixci.py').unlink(missing_ok=True)

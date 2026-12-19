import pathlib
for fp in pathlib.Path('supabase/functions').glob('*/index.ts'):
    s=fp.read_text()
    if 'function isPreviewOrigin(origin)' in s:
        fp.write_text(s.replace('function isPreviewOrigin(origin)','function isPreviewOrigin(origin: string): boolean')); print('typed',fp)
for f in ['e2e/gaps-gate.spec.js','e2e/mobile-390-ux.spec.js']:
    p=pathlib.Path(f); s=p.read_text(); print(f,s.splitlines()[0])
    p.write_text(s.replace("from '@playwright/test'","from './gate.js'"))
for base in ['src','scripts','docs','e2e']:
    for fp in pathlib.Path(base).rglob('*'):
        if fp.is_file() and fp.suffix in ('.js','.json'):
            t=fp.read_text(errors='ignore')
            if 'featureInventory' in t:
                print('INV',fp)
                for l in t.splitlines():
                    if 'permanent-gate' in l or 'checklist' in l.lower() or 'inventory' in l.lower(): print(l.strip()[:220])
for f in ['fixci.py','fixci2.py']:
    pathlib.Path(f).unlink(missing_ok=True)
print('DONE')

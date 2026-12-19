import pathlib
for f in ['docs/feature-inventory-checklist.md','docs/deployment-cross-check.json']:
    p=pathlib.Path(f); lines=p.read_text().splitlines(True)
    for i,l in enumerate(lines):
        if 'permanent-gate' in l: print(f,i,l.rstrip()[:250])
    for name in ['gaps-gate.spec.js','mobile-390-ux.spec.js']:
        if name not in p.read_text():
            for i,l in enumerate(lines):
                if 'permanent-gate.spec.js' in l:
                    lines.insert(i+1,l.replace('permanent-gate.spec.js',name)); print('added',f,name); break
    p.write_text(''.join(lines))
pathlib.Path('fixinv.py').unlink(missing_ok=True)
print('DONE')

import pathlib
p=pathlib.Path('playwright.config.js')
lines=p.read_text().splitlines(True)
lines=[l for l in lines if 'mobile-390-ux' not in l]
out=[]
done=False
for l in lines:
    out.append(l)
    if not done and 'permanent-gate.spec.js' in l and l.strip().startswith(chr(39)):
        indent=l[:len(l)-len(l.lstrip())]
        out.append(indent+chr(39)+'**/mobile-390-ux.spec.js'+chr(39)+',\n')
        done=True
print('inserted',done)
p.write_text(''.join(out))

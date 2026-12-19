import pathlib, json, copy
p=pathlib.Path('docs/deployment-cross-check.json')
data=json.loads(p.read_text())
want=['permanent-gate.spec.js','gaps-gate.spec.js','mobile-390-ux.spec.js']
def walk(o):
    if isinstance(o,dict):
        for v in o.values(): yield from walk(v)
    elif isinstance(o,list):
        yield o
        for v in o: yield from walk(v)
for lst in walk(data):
    ids=[x.get('id') for x in lst if isinstance(x,dict)]
    if any(i in want for i in ids):
        base=next(x for x in lst if isinstance(x,dict) and x.get('id') in want)
        print('section ids sample',ids[:3],'base',base)
        for w in want:
            if w not in ids:
                row=copy.deepcopy(base); row['id']=w
                if 'evidence' in row: row['evidence']='Playwright guest/'+w+' in CI'
                lst.append(row); print('added row',w)
    if 'e2e/permanent-gate.spec.js' in lst:
        for w in want[1:]:
            if 'e2e/'+w not in lst: lst.append('e2e/'+w); print('added list','e2e/'+w)
p.write_text(json.dumps(data,indent=2,sort_keys=True)+'\n')
pathlib.Path('fixinv2.py').unlink(missing_ok=True)
print('DONE')

import pathlib
fn=["function isPreviewOrigin(origin) {","  try { const u = new URL(origin); return u.protocol === 'https:' && u.hostname.endsWith('.nandhamusic.pages.dev') } catch { return false }","}"]
for fp in pathlib.Path('supabase/functions').glob('*/index.ts'):
    lines=fp.read_text().splitlines()
    if not any('ALLOWED_ORIGINS' in l for l in lines): continue
    out=[]; skip=0
    for l in lines:
        if skip>0:
            skip-=1; continue
        if l.startswith('function isPreviewOrigin'):
            skip=2; continue
        out.append(l)
    idx=[i for i,l in enumerate(out) if l.startswith('function corsHeaders')]
    if not idx:
        idx=[i for i,l in enumerate(out) if l.startswith('async function')]
    assert idx, fp
    out=out[:idx[0]]+fn+out[idx[0]:]
    s='\n'.join(out)+'\n'
    if 'isPreviewOrigin(origin)' not in s:
        s=s.replace('ALLOWED_ORIGINS.has(origin)','(ALLOWED_ORIGINS.has(origin) || isPreviewOrigin(origin))')
    fp.write_text(s); print(fp, s.count('function isPreviewOrigin'))
for f in ['fix153.py','fixcors.py','fixpw.py','fixgaps.py','fixcors2.py']:
    pathlib.Path(f).unlink(missing_ok=True)
print('DONE')

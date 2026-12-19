import pathlib, re
for name in ['get-audio-url','redis-cache']:
    p=pathlib.Path('supabase/functions')/name/'index.ts'; s=p.read_text()
    pat=re.compile(r'function isPreviewOrigin\(origin: string\): boolean \{.*?\n\}', re.S)
    new="// Self-contained for dashboard paste deploy (no _shared import).\nconst isPreviewOrigin = (origin: string): boolean => { try { const u = new URL(origin); return u.protocol === 'https:' && u.hostname.endsWith('.nandhamusic.pages.dev') } catch { return false } }"
    s2,n=pat.subn(new,s,count=1); print(name,n); p.write_text(s2)
pathlib.Path('fixdup.py').unlink(missing_ok=True)
print('DONE')

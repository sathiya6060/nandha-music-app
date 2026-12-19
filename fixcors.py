import pathlib, re
fn='''function isPreviewOrigin(origin) {
  try { const u = new URL(origin); return u.protocol === 'https:' && u.hostname.endsWith('.nandhamusic.pages.dev') } catch { return false }
}
'''
for fp in pathlib.Path('supabase/functions').glob('*/index.ts'):
    s=fp.read_text()
    if 'ALLOWED_ORIGINS' not in s: continue
    s=s.replace('\n'+fn,'\n').replace(fn,'')
    if 'ALLOWED_ORIGINS.has(origin)' in s and 'isPreviewOrigin(origin)' not in s:
        s=s.replace('ALLOWED_ORIGINS.has(origin)','(ALLOWED_ORIGINS.has(origin) || isPreviewOrigin(origin))')
    i=s.index('const ALLOWED_ORIGINS')
    j=s.index('])',i)+2
    s=s[:j]+'\n'+fn+s[j:]
    fp.write_text(s); print('fixed',fp)
print('DONE')

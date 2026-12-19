import pathlib, re
for fp in pathlib.Path('supabase/functions').glob('*/index.ts'):
    s=fp.read_text()
    s2=re.sub(r'(async function \w+\([^)]*\))\n\n+(: Promise)', r'\1 \2', s)
    if s2!=s: fp.write_text(s2); print('joined',fp)
p=pathlib.Path('src/player/PlayerContext.jsx'); s=p.read_text()
print('onPlaying pause present', '.pause()' in s[s.index('const onPlaying'):])
p=pathlib.Path('src/player/__tests__/playerPauseBuffering.test.js'); s=p.read_text()
p.write_text(s.replace("'audio.pause()'", "'.pause()'").replace('"audio.pause()"', '".pause()"'))
for f in ['fix153.py','fixcors.py','fixpw.py','fixgaps.py','fixcors2.py','fixfinal.py']:
    pathlib.Path(f).unlink(missing_ok=True)
print('DONE')

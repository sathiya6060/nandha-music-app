import pathlib, subprocess
p=pathlib.Path('src/player/PlayerContext.jsx'); s=p.read_text()
old='const onPlaying = () => setIsBuffering(false)'
new='''const onPlaying = () => {
      if (pendingPauseRef.current) {
        pendingPauseRef.current = false
        audio.pause()
        setIsPlaying(false)
      }
      setIsBuffering(false)
    }'''
print('onPlaying found', old in s)
s=s.replace(old,new); p.write_text(s)
c=pathlib.Path('CHANGELOG.md'); t=c.read_text()
if 'gaps-gate' not in t:
    t=t.replace('## [1.2.53]', '## [1.2.53]',1)
    lines=t.splitlines(True)
    for i,l in enumerate(lines):
        if '[1.2.53]' in l:
            lines.insert(i+1,'- Gaps gate E2E (`e2e/gaps-gate.spec.js`): deploy proof via version.json, logo bare-N check, console error/warning 0/0, LCP budget <4000ms.\n'); break
    c.write_text(''.join(lines))
for f in ['docs/6docs/02-TRD.md','docs/6docs/06-Implementation-Plan.md']:
    q=pathlib.Path(f); u=q.read_text()
    if 'gaps gate' not in u:
        q.write_text(u.replace('mobile 390 UX E2E gate','mobile 390 UX E2E gate, gaps gate (deploy proof, logo bare-N, console 0/0, LCP budget)',1))
for f in ['fixpause.py','fixapply.py']:
    pathlib.Path(f).unlink(missing_ok=True)
print(subprocess.run(['git','diff','--stat'],capture_output=True,text=True).stdout)
print(subprocess.run(['git','status','--short'],capture_output=True,text=True).stdout)

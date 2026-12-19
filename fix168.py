import pathlib, re
out = []
def show(label, text): out.append('== ' + label + ' ==\n' + text[:6000])
def grep(pat, roots):
    hits = []
    for r in roots:
        for p in pathlib.Path(r).rglob('*'):
            if p.is_file() and p.suffix in ('.js','.jsx','.ts','.sql','.md','.mjs','.json','.yml'):
                try: s = p.read_text(errors='ignore')
                except: continue
                for i, line in enumerate(s.splitlines(), 1):
                    if re.search(pat, line): hits.append(str(p) + ':' + str(i) + ': ' + line.strip()[:160])
    return chr(10).join(hits[:60])
show('sql tests', chr(10).join(sorted(str(p) for p in pathlib.Path('supabase/tests').glob('*'))))
show('lyrics schema', grep('lyrics', ['supabase/migrations']))
show('daily mix', grep('daily|DailyMix|weekly', ['src/lib']))
show('aarti', grep('aarti|Aarti', ['src']))
show('HLS_ENFORCE', grep('HLS_ENFORCE|hlsEnforce', ['src','supabase/functions','scripts']))
show('card toggle live-cover', grep('card|toggle|Pause|Play', ['e2e']))
p = pathlib.Path('scripts/check-pr-rules.mjs')
show('check-pr-rules', p.read_text() if p.exists() else 'missing')
tests = sorted(pathlib.Path('supabase/tests').glob('*.sql'))
if tests: show('sample sql test ' + tests[-1].name, tests[-1].read_text())
pathlib.Path('audit3.txt').write_text(chr(10).join(out))
print('wrote audit3')

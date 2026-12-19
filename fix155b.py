import pathlib
p=pathlib.Path('src/lib/turnstile.js');s=p.read_text();print(s)
s=s.replace("if (enabled === 0 || enabled === '0' || enabled === false) return ''","if (enabled === undefined || enabled === 0 || enabled === '0' || enabled === false) return ''")
s=s.replace('Defaults to ON (fail-closed for the widget, but login never breaks:','Defaults OFF until site settings load (no widget flash/CLS/console when CAPTCHA is disabled; login never breaks:')
p.write_text(s)
import glob
for f in glob.glob('src/lib/__tests__/*turnstile*'): print(f,pathlib.Path(f).read_text()[-800:])
print('ok')

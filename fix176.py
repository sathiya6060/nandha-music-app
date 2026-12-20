import glob, re
out = []
for p in sorted(glob.glob('e2e/*.js')):
    s = open(p).read()
    hits = [k for k in ['turnstileEnabled', 'const json', 'route.fulfill', 'page.route', 'site_settings', 'siteSettings'] if k in s]
    if hits:
        out.append(p + ' ' + ','.join(hits))
        for i, line in enumerate(s.splitlines(), 1):
            if any(k in line for k in ['turnstileEnabled', 'const json', 'page.route', 'site_settings']):
                out.append(str(i) + ': ' + line.strip()[:180])
out.append('---LOGIN---')
for i, line in enumerate(open('src/pages/Login.jsx').read().splitlines(), 1):
    if re.search(r'turnstile|captcha|security check|auth-captcha', line, re.I):
        out.append(str(i) + ': ' + line.strip()[:180])
out.append('---MIX---')
for i, line in enumerate(open('src/pages/MixPage.jsx').read().splitlines(), 1):
    out.append(str(i) + ': ' + line.rstrip()[:180])
open('inspect.txt', 'w').write('\n'.join(out))
print('inspect written', len(out))

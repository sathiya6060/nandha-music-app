import glob, re
out = []
M = 'e2e/mock-backend.js'
s = open(M).read()
if 'RESPONSE_DELAYS' not in s:
    helpers = (
        "const RESPONSE_DELAYS = { siteSettings: 700, session: 450, artists: 300, tracks: 600, albums: 900 }\n"
        "const responseDelayMs = (route) => { const u = route.request().url(); if (u.includes('site_settings')) return RESPONSE_DELAYS.siteSettings; if (u.includes('/auth/v1/')) return RESPONSE_DELAYS.session; if (u.includes('/artists')) return RESPONSE_DELAYS.artists; if (u.includes('/tracks')) return RESPONSE_DELAYS.tracks; if (u.includes('/albums')) return RESPONSE_DELAYS.albums; return 0 }\n"
        "const delayedFulfill = async (route, options) => { const d = responseDelayMs(route); if (d) await new Promise((r) => setTimeout(r, d)); return route.fulfill(options) }\n"
    )
    s = helpers + s
    s = s.replace('route.fulfill(', 'delayedFulfill(route, ')
    # restore the helper's own call
    s = s.replace('return delayedFulfill(route, options)', 'return route.fulfill(options)')
    open(M, 'w').write(s)
    out.append('mock delayed fulfill installed, calls=' + str(s.count('delayedFulfill(route,')))
else:
    out.append('mock already delayed')
for p in sorted(glob.glob('src/**/*.js') + glob.glob('src/**/*.jsx')):
    t = open(p).read()
    if 'turnstile_enabled' in t or 'turnstileEnabled' in t:
        for i, line in enumerate(t.splitlines(), 1):
            if 'turnstile_enabled' in line or 'turnstileEnabled' in line:
                out.append(p + ':' + str(i) + ': ' + line.strip()[:180])
out.append('---MOCK 80-140---')
for i, line in enumerate(open(M).read().splitlines(), 1):
    if 80 <= i <= 140:
        out.append(str(i) + ': ' + line.rstrip()[:180])
G = 'src/pages/Login.jsx'
g = open(G).read()
old = "<div className={config.turnstileSiteKey ? 'auth-captcha-slot' : undefined} style={config.turnstileSiteKey ? styles.captchaSlot : undefined}>"
if old in g:
    g = g.replace(old, "<div className=\"auth-captcha-slot\" style={styles.captchaSlot}>")
    open(G, 'w').write(g)
    out.append('login slot always rendered')
else:
    out.append('login slot pattern MISS')
T = 'src/styles/theme.css'
t = open(T).read()
if 'page-head{min-height:212px}' not in t:
    t = t.rstrip() + '\n@media (max-width:700px){.page-head{min-height:212px}}\n'
    open(T, 'w').write(t)
    out.append('page-head reserve added')
open('inspect.txt', 'w').write('\n'.join(out))
print('fix177 done', len(out))

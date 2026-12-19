import pathlib, re
def read(p): return pathlib.Path(p).read_text()
def write(p,s): pathlib.Path(p).write_text(s); print('wrote',p)
def rsub(p,pat,new):
    s=read(p); s2,n=re.subn(pat,new,s,count=1); assert n==1,(p,pat[:60]); write(p,s2)
rsub('e2e/live-cover.spec.js', r"\(AUTH_ROUTES\.has\(route\) && line\.includes\('challenges\.cloudflare\.com'\)\)", "(AUTH_ROUTES.has(route) && line.includes('challenges.cloudflare.com')) || line.includes('[Cloudflare Turnstile] Debug:')")
rsub('e2e/live-cover.spec.js', r"const hrefs = await page\.\$\$eval\('main a\[href\]', \(as\) => \[\.\.\.new Set\(as\.map\(\(a\) => a\.getAttribute\('href'\)\)\)\]\)", "let hrefs = []\n  await expect.poll(async () => { hrefs = await page.$$eval('main a[href]', (as) => [...new Set(as.map((a) => a.getAttribute('href')))]); return hrefs.filter((h) => h && h.startsWith('/track/')).length }, { timeout: 20000 }).toBeGreaterThan(0)")
rsub('e2e/live-cover.spec.js', r"await box\.click\(\)", "await expect(box, 'search page searchbox').toBeVisible({ timeout: 20000 })\n  await box.click()")
for p in ['docs/6docs/02-TRD.md','docs/6docs/06-Implementation-Plan.md']:
    s=read(p)
    if '1.2.54' not in s:
        write(p, s.rstrip()+'\n\n- 19 Dec 2026 v1.2.54: deploy #28 cover-gate fix (PostHog webdriver guard + regression test, cover-gate async locator races, Turnstile Debug known-noise), PRD gate matrix merged.\n')
print('DONE')

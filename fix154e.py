import pathlib, re
def read(p): return pathlib.Path(p).read_text()
def write(p,s): pathlib.Path(p).write_text(s); print('wrote',p)
def rsub(p,pat,fn):
    s=read(p); s2,n=re.subn(pat,fn,s,count=1); assert n==1,(p,pat[:60]); write(p,s2)
rsub('e2e/live-cover.spec.js', r"return (AUTH_ROUTES\.has\(route\) && .*\.test\(line\))", lambda m: "return line.includes('[Cloudflare Turnstile] Debug:') || ("+m.group(1)+")")
rsub('e2e/live-cover.spec.js', r"const hrefs = await page\.\$\$eval\('main a\[href\]', \(as\) => \[\.\.\.new Set\(as\.map\(\(a\) => a\.getAttribute\('href'\)\)\)\]\)", lambda m: "let hrefs = []\n  await expect.poll(async () => { hrefs = await page.$$eval('main a[href]', (as) => [...new Set(as.map((a) => a.getAttribute('href')))]); return hrefs.filter((h) => h && h.startsWith('/track/')).length }, { timeout: 20000 }).toBeGreaterThan(0)")
rsub('e2e/live-cover.spec.js', r"await box\.click\(\)", lambda m: "await expect(box, 'search page searchbox').toBeVisible({ timeout: 20000 })\n  await box.click()")
for p in ['docs/6docs/02-TRD.md','docs/6docs/06-Implementation-Plan.md']:
    s=read(p)
    if '1.2.54' not in s:
        write(p, s.rstrip()+'\n\n- 19 Dec 2026 v1.2.54: deploy #28 cover-gate fix (PostHog webdriver guard + regression test, cover-gate async locator races, Turnstile Debug known-noise), PRD gate matrix merged.\n')
print('DONE')

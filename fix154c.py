import pathlib
def read(p): return pathlib.Path(p).read_text()
def write(p,s): pathlib.Path(p).write_text(s); print('wrote',p)
def sub(p,old,new,count=1):
    s=read(p); assert old in s, (p,old[:80]); write(p,s.replace(old,new,count))
sub('e2e/live-cover.spec.js',"    (AUTH_ROUTES.has(route) && line.includes('challenges.cloudflare.com'))\n","    (AUTH_ROUTES.has(route) && line.includes('challenges.cloudflare.com')) ||\n    // Turnstile widget third-party Debug chatter (not error/warning).\n    line.includes('[Cloudflare Turnstile] Debug:')\n")
sub('e2e/live-cover.spec.js',"  const hrefs = await page.$$eval('main a[href]', (as) => [...new Set(as.map((a) => a.getAttribute('href')))])\n","  // Catalog renders async; poll for detail links, still required below.\n  let hrefs = []\n  await expect.poll(async () => {\n    hrefs = await page.$$eval('main a[href]', (as) => [...new Set(as.map((a) => a.getAttribute('href')))])\n    return hrefs.filter((h) => h && h.startsWith('/track/')).length\n  }, { timeout: 20000 }).toBeGreaterThan(0)\n")
sub('e2e/live-cover.spec.js',"  const box = page.locator('main').getByRole('searchbox').first()\n  await box.click()\n","  const box = page.locator('main').getByRole('searchbox').first()\n  await expect(box, 'search page searchbox').toBeVisible({ timeout: 20000 })\n  await box.click()\n")
for p in ['docs/6docs/02-TRD.md','docs/6docs/06-Implementation-Plan.md']:
    s=read(p)
    if '1.2.54' not in s:
        write(p, s.rstrip()+'\n\n- 19 Dec 2026 v1.2.54: deploy #28 cover-gate fix (PostHog webdriver guard + regression test, cover-gate async locator races, Turnstile Debug known-noise), PRD gate matrix merged.\n')
print('DONE')

// UI rules gate (v1.2.30) — layout/usability rules checked on EVERY main
// route at BOTH 390 px (phone) and 1440 px (desktop), so a UI regression
// fails CI instead of being found by hand later. Rules (no allowlist):
//   U1 no horizontal page scroll        U2 no visible element sticking out of the viewport
//   U3 every <img> loaded, with alt     U4 every button/link/input has an accessible name
//   U5 exactly one <h1>                 U6 interactive targets >= 24x24 px (WCAG 2.2 AA 2.5.8)
//   U7 core player flow works: play, pause, next, previous (no dead buttons)
// Screenshots are attached for human review (not pixel-compared: that is
// visual.spec.js). Runs against the deterministic mock backend.
import { test, expect } from './gate.js'
import { TRACK_TA, detectMode, dismissCookies, suppressAartiAlarm, waitForRouteSettled, waitForImages } from './mode.js'

const ROUTES = [
  { slug: 'home', path: '/' },
  { slug: 'search', path: '/search' },
  { slug: 'discover', path: '/discover' },
  { slug: 'library', path: '/library' },
  { slug: 'track', path: '/track/vaazhvinil-orumurayenum' },
  { slug: 'login', path: '/login' },
  { slug: 'epk', path: '/epk' },
]
const VIEWPORTS = [
  { name: 'phone-390', width: 390, height: 844 },
  { name: 'desktop-1440', width: 1440, height: 900 },
]

async function audit(page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    const visible = (el) => {
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'
    }
    const name = (el) =>
      (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title') ||
        el.textContent || el.getAttribute('alt') || el.getAttribute('placeholder') || '').trim()
    const desc = (el) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''}`
    const out = { scrollX: document.documentElement.scrollWidth - vw, outside: [], brokenImg: [], noName: [], h1: 0, small: [] }
    out.h1 = document.querySelectorAll('h1').length
    for (const img of document.images) {
      if (!visible(img)) continue
      if (!img.complete || img.naturalWidth === 0) out.brokenImg.push(img.src.slice(-60))
      if (!img.hasAttribute('alt')) out.brokenImg.push('no-alt:' + img.src.slice(-60))
    }
    for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button]')) {
      if (!visible(el)) continue
      if (el.closest('[aria-hidden="true"]')) continue
      const r = el.getBoundingClientRect()
      if (!name(el) && !(el.labels && el.labels.length)) out.noName.push(desc(el))
      const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline'
      if (!inline && (r.width < 24 || r.height < 24)) out.small.push(`${desc(el)} ${Math.round(r.width)}x${Math.round(r.height)}`)
    }
    for (const el of document.querySelectorAll('main *, header *, nav *')) {
      if (!visible(el)) continue
      if (el.closest('[aria-hidden="true"], .sr-only, [data-scroll-x], .scroll-x, [style*="overflow"]')) continue
      const r = el.getBoundingClientRect()
      if (r.right > vw + 1 && r.left < vw && getComputedStyle(el).position !== 'fixed') {
        // allow elements inside an intentionally scrollable container
        let p = el.parentElement, scrollable = false
        while (p && p !== document.body) {
          const o = getComputedStyle(p).overflowX
          if ((o === 'auto' || o === 'scroll' || o === 'hidden') && p.getBoundingClientRect().right <= vw + 1) { scrollable = true; break }
          p = p.parentElement
        }
        if (!scrollable) out.outside.push(`${desc(el)} right=${Math.round(r.right)} vw=${vw}`)
      }
    }
    return out
  })
}

for (const vp of VIEWPORTS) {
  for (const route of ROUTES) {
    test(`UI rules U1-U6: ${route.slug} @ ${vp.name}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await suppressAartiAlarm(page)
      await detectMode(page)
      await dismissCookies(page)
      await page.goto(route.path)
      await waitForRouteSettled(page, route.slug)
      await waitForImages(page).catch(() => {})
      const res = await audit(page)
      await testInfo.attach(`${route.slug}-${vp.name}`, { body: await page.screenshot({ fullPage: false }), contentType: 'image/png' })
      const report = JSON.stringify(res, null, 2)
      expect(res.scrollX, `U1 horizontal scroll\n${report}`).toBeLessThanOrEqual(1)
      expect(res.outside, `U2 elements outside viewport\n${report}`).toEqual([])
      expect(res.brokenImg, `U3 broken/alt-less images\n${report}`).toEqual([])
      expect(res.noName, `U4 controls without accessible name\n${report}`).toEqual([])
      expect(res.h1, `U5 exactly one h1\n${report}`).toBe(1)
      expect(res.small, `U6 tap targets < 24px\n${report}`).toEqual([])
    })
  }
}

// U7 — the core player controls must actually do something, at both sizes.
// (Before v1.2.30 no E2E clicked Pause / Next / Previous at all.)
for (const vp of VIEWPORTS) {
  test(`UI rule U7: play, pause, next, previous work @ ${vp.name}`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await suppressAartiAlarm(page)
    await detectMode(page)
    await dismissCookies(page)
    await page.goto('/')
    await waitForRouteSettled(page, 'home')
    await expect(page.getByRole('button', { name: TRACK_TA }).first()).toBeVisible({ timeout: 30000 })
    // A track CARD (Popular / Daily Mix section): its queue is the section.
    await page.locator('.track-card__play-btn').first().click()
    const bar = page.locator('.player-bar')
    await expect(bar).toBeVisible()
    // Guest preview plays: the main button flips to Pause.
    await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible({ timeout: 15000 })
    // The player ignores a Pause tap inside its double-tap grace window
    // (PR #17, by design), so wait it out like a real listener would.
    await page.waitForTimeout(1500)
    await bar.getByRole('button', { name: 'Pause' }).click()
    await expect(bar.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
    await bar.getByRole('button', { name: 'Play', exact: true }).click()
    await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible()
    await page.waitForTimeout(1500)
    // Next / Previous are enabled (queue > 1) and keep the bar alive.
    const next = bar.getByRole('button', { name: 'Next' })
    const prev = bar.getByRole('button', { name: 'Previous' })
    await expect(next).toBeEnabled()
    const before = await bar.innerText()
    await next.click()
    await expect(bar).toBeVisible()
    await expect.poll(async () => bar.innerText(), { timeout: 10000 }).not.toBe(before)
    await prev.click()
    await expect(bar).toBeVisible()
    await expect.poll(async () => bar.innerText(), { timeout: 10000 }).toBe(before)
  })
}

// Meta-test: prove the audit really detects violations (a gate that cannot
// fail is worthless).
test('UI audit detects a deliberately broken page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/login')
  await page.evaluate(() => {
    const m = document.querySelector('main') || document.body
    m.insertAdjacentHTML('beforeend', '<div style="width:900px;height:10px">x</div><button style="width:10px;height:10px"></button><img src="/nope.png">')
  })
  const res = await audit(page)
  expect(res.scrollX).toBeGreaterThan(1)
  expect(res.noName.length).toBeGreaterThan(0)
  expect(res.small.length).toBeGreaterThan(0)
})

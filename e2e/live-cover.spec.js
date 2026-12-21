// E2E COVER GATE (v1.2.51). One spec that covers the app the way a full
// manual cover does, and runs in THREE places:
//   1. PR CI, guest project, mock backend      (catches UI regressions early)
//   2. deploy-stop on the Cloudflare preview   (real Supabase/Redis/Tigris)
//   3. after deploy on the live site           (playwright.cover.config.js)
// Read-only guest: no sign-in, no writes. For every route x {390, 1280}:
//   status, zero console/page/CSP/network errors, no horizontal overflow,
//   images loaded with alt, controls named, one h1, tap targets, CLS <= 0.05.
// Plus the controls a listener uses: card play (< 1.5 s), pause, next,
// previous, as-you-type search, and every nav link.
// A route added to src/App.jsx without being listed here fails the vitest
// contract (src/lib/__tests__/coverGateContract.test.js).
import { test as plainTest, expect as plainExpect } from '@playwright/test'
import { test as mockTest } from './mock-backend.js'
import { dismissCookies, suppressAartiAlarm } from './mode.js'
import { isKnownNoise } from './cover-gate-noise.js'

const LIVE = Boolean(process.env.PLAYWRIGHT_BASE_URL)
const test = LIVE ? plainTest : mockTest
const expect = plainExpect

export const COVER_STATIC_ROUTES = [
  '/', '/discover', '/search', '/library', '/liked', '/playlists', '/epk',
  '/profile', '/submit', '/settings', '/login', '/forgot-password',
  '/reset-password', '/privacy', '/terms', '/cookies', '/refund',
]
export const COVER_REDIRECTS = ['/signup', '/press', '/artist', '/about']
export const COVER_DETAIL_PREFIXES = ['/track/', '/album/', '/artist/', '/playlist/', '/mix/']
const AUTH_ROUTES = new Set(['/login', '/forgot-password', '/reset-password'])
const VIEWPORTS = [
  { name: 'mobile-390', width: 390, height: 844 },
  { name: 'desktop-1280', width: 1280, height: 800 },
]
const CLS_BUDGET = 0.05
const PLAY_BUDGET_MS = 1500

function collect(page) {
  const violations = []
  const strip = (u) => String(u || '').split('?')[0].split('#')[0]
  page.on('console', (m) => violations.push(`console ${m.type()}: ${m.text()} @ ${strip(m.location().url)}`))
  page.on('pageerror', (e) => violations.push(`pageerror: ${e.message}`))
  page.on('requestfailed', (r) => {
    if (r.failure()?.errorText === 'net::ERR_ABORTED') return
    violations.push(`requestfailed: ${strip(r.url())} ${r.failure()?.errorText || ''}`)
  })
  page.on('response', (r) => {
    if (r.status() >= 400) violations.push(`http ${r.status()}: ${strip(r.url())}`)
  })
  return violations
}

async function installObservers(page) {
  await page.addInitScript(() => {
    window.__cls = 0
    window.__layoutShifts = []
    window.__csp = []
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.hadRecentInput) continue
          window.__cls += e.value
          const pathOf = (n) => { const out = []; for (let i = 0, x = n; x && x.tagName && i < 5; i += 1, x = x.parentElement) out.push(`${x.tagName.toLowerCase()}${x.id ? '#' + x.id : ''}${typeof x.className === 'string' && x.className ? '.' + x.className.split(' ')[0] : ''}`); return out.join(' < ') }
          window.__layoutShifts.push({
            value: Math.round(e.value * 10000) / 10000,
            at: Math.round(e.startTime),
            sources: (e.sources || []).map(({ node, previousRect, currentRect }) => ({
              element: node
                ? {
                    tag: node.tagName?.toLowerCase() || '',
                    id: node.id || '',
                    className: typeof node.className === 'string' ? node.className : '',
                    text: (node.textContent || '').trim().slice(0, 80),
                    path: pathOf(node),
                  }
                : null,
              previous: previousRect && {
                x: Math.round(previousRect.x),
                y: Math.round(previousRect.y),
                width: Math.round(previousRect.width),
                height: Math.round(previousRect.height),
              },
              current: currentRect && {
                x: Math.round(currentRect.x),
                y: Math.round(currentRect.y),
                width: Math.round(currentRect.width),
                height: Math.round(currentRect.height),
              },
            })),
          })
        }
      }).observe({ type: 'layout-shift', buffered: true })
    } catch { /* unsupported */ }
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.effectiveDirective} ${e.blockedURI}`))
  })
}

async function audit(page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    const visible = (el) => {
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el)
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'
    }
    const nameOf = (el) => (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title') || el.textContent || el.getAttribute('placeholder') || '').trim()
    const desc = (el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''}`
    const geometry = {}
    for (const selector of [
      '.topbar',
      '.topbar__actions',
      '.topbar__auth',
      '.topbar__auth-loading',
      '.topbar__account',
      '.auth-captcha-slot',
      '[data-testid="turnstile-widget"]',
      '.cf-turnstile',
      '.artist-loading',
      '.detail-head',
      '.detail-head__cover',
      '.app-footer',
    ]) {
      const el = document.querySelector(selector)
      if (!el) continue
      const r = el.getBoundingClientRect()
      const style = getComputedStyle(el)
      geometry[selector] = {
        x: Math.round(r.x),
        y: Math.round(r.y),
        width: Math.round(r.width),
        height: Math.round(r.height),
        minHeight: style.minHeight,
        display: style.display,
        flexWrap: style.flexWrap,
        boxSizing: style.boxSizing,
        lineHeight: style.lineHeight,
      }
    }
    const out = {
      overflow: document.documentElement.scrollWidth - vw,
      images: [],
      noName: [],
      small: [],
      h1: document.querySelectorAll('h1').length,
      cls: Math.round((window.__cls || 0) * 1000) / 1000,
      layoutShifts: window.__layoutShifts || [],
      // Diagnostics only: everything stacked above <main> and where <main>
      // and the footer ended up, so a failing deploy names the culprit.
      chrome: (() => {
        const m = document.querySelector('main'); const f = document.querySelector('.app-footer')
        const above = []
        for (let x = m; x && x !== document.body; x = x.parentElement) {
          for (let sib = x.previousElementSibling; sib; sib = sib.previousElementSibling) above.push(`${sib.tagName.toLowerCase()}${typeof sib.className === 'string' && sib.className ? '.' + sib.className.split(' ')[0] : ''}:${Math.round(sib.getBoundingClientRect().height)}`)
        }
        return { mainTop: m ? Math.round(m.getBoundingClientRect().top + scrollY) : null, mainH: m ? Math.round(m.getBoundingClientRect().height) : null, footerTop: f ? Math.round(f.getBoundingClientRect().top + scrollY) : null, footerVisibility: f ? getComputedStyle(f).visibility : null, above }
      })(),
      geometry,
      csp: window.__csp || [],
    }
    for (const img of document.images) {
      if (!visible(img)) continue
      if (!img.hasAttribute('alt')) out.images.push('no-alt ' + img.src.slice(-50))
      else if (!img.complete || img.naturalWidth === 0) out.images.push('broken ' + img.src.slice(-50))
    }
    for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button]')) {
      if (!visible(el) || el.closest('[aria-hidden="true"]')) continue
      // A checkbox/radio's target is its <label> (WCAG 2.5.8 allows it).
      const box = el.closest('label') || el
      const r = box.getBoundingClientRect()
      if (!nameOf(el) && !(el.labels && el.labels.length)) out.noName.push(desc(el))
      const inline = el.tagName === 'A' && getComputedStyle(el).display === 'inline'
      if (!inline && (r.width < 24 || r.height < 24)) out.small.push(`${desc(el)} ${Math.round(r.width)}x${Math.round(r.height)}`)
    }
    return out
  })
}

// General route CLS is enforced against a real deployment (real image and
// data timing). The targeted signup/artist contract below is deterministic
// and enforces the same budget against the mock backend in CI too.
function cls(a, where, report) {
  expect(a.cls, `CLS > ${CLS_BUDGET} on ${where}\n${report}`).toBeLessThanOrEqual(CLS_BUDGET)
}

async function settle(page) {
  await page.waitForLoadState('load')
  await page.waitForTimeout(1500) // let lazy content + late layout shifts land
  // Broken=0 gate (21 Dec 2026): scroll the whole page so lazy
  // below-fold covers actually load, then back to top. Without this
  // a lazy cover that never entered the viewport reads naturalWidth=0
  // and a real broken cover can hide below the fold uncounted.
  await page.evaluate(async () => {
    const step = Math.max(300, Math.floor(innerHeight * 0.8))
    for (let y = 0; y < document.body.scrollHeight; y += step) {
      scrollTo(0, y)
      await new Promise((r) => setTimeout(r, 200))
    }
    scrollTo(0, document.body.scrollHeight)
    await new Promise((r) => setTimeout(r, 400))
    scrollTo(0, 0)
  })
  // Wait for visible images still in flight (nothing skipped or removed:
  // broken/404/400 images still fail the audit with naturalWidth === 0).
  await page.evaluate(async () => {
    const imgs = [...document.images].filter((img) => {
      const r = img.getBoundingClientRect()
      const cs = getComputedStyle(img)
      return !img.complete && r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'
    })
    await Promise.all(
      imgs.map(
        (img) =>
          new Promise((resolve) => {
            const done = () => resolve()
            const timer = setTimeout(done, 8000)
            img.addEventListener('load', () => { clearTimeout(timer); done() }, { once: true })
            img.addEventListener('error', () => { clearTimeout(timer); done() }, { once: true })
          }),
      ),
    )
  })
}

async function prepare(page, vp) {
  await page.setViewportSize({ width: vp.width, height: vp.height })
  await suppressAartiAlarm(page)
  await installObservers(page)
}

for (const vp of VIEWPORTS) {
  for (const route of [...COVER_STATIC_ROUTES, ...COVER_REDIRECTS]) {
    test(`cover route ${route} @ ${vp.name}`, async ({ page }) => {
      await prepare(page, vp)
      const violations = collect(page)
      await page.goto('/')
      await dismissCookies(page)
      violations.length = 0
      const res = await page.goto(route)
      expect(res?.status() ?? 0, `${route} main document status`).toBeLessThan(400)
      await settle(page)
      const a = await audit(page)
      if (['/signup', '/artist'].includes(route)) {
        console.log(`[cover-cls] ${JSON.stringify({ route, viewport: vp.name, cls: a.cls, geometry: a.geometry, chrome: a.chrome, layoutShifts: a.layoutShifts })}`)
      }
      const real = violations.filter((v) => !isKnownNoise(route, v))
      const report = JSON.stringify({ ...a, violations: real }, null, 2)
      expect(real, `console/network/page errors on ${route}\n${report}`).toEqual([])
      expect(a.csp, `CSP violations\n${report}`).toEqual([])
      expect(a.overflow, `horizontal overflow\n${report}`).toBeLessThanOrEqual(1)
      expect(a.images, `images\n${report}`).toEqual([])
      expect(a.noName, `controls without accessible name\n${report}`).toEqual([])
      expect(a.h1, `exactly one h1\n${report}`).toBe(1)
      expect(a.small, `tap targets < 24px\n${report}`).toEqual([])
      cls(a, `route ${route}`, report)
    })
  }

  test(`cover unknown route is a real 404 @ ${vp.name}`, async ({ page }) => {
    await prepare(page, vp)
    const res = await page.goto('/zz-cover-gate-nonexistent')
    // The 404 STATUS comes from the Cloudflare Pages middleware, which only
    // exists on a real deployment; the local static server answers 200.
    if (LIVE) expect(res?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('main, body').first()).toBeVisible()
  })

  test(`cover detail routes discovered from Home @ ${vp.name}`, async ({ page }) => {
    await prepare(page, vp)
    const violations = collect(page)
    await page.goto('/')
    await dismissCookies(page)
    await settle(page)
    let hrefs = []
  await expect.poll(async () => { hrefs = await page.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href'))); return hrefs.filter((h) => h && h.startsWith('/track/')).length }, { timeout: 20000 }).toBeGreaterThan(0)
    const found = COVER_DETAIL_PREFIXES.map((p) => hrefs.find((h) => h && h.startsWith(p))).filter(Boolean)
    // Track + at least one more detail kind must be reachable from Home;
    // an empty list means the catalog or links broke (loud, never a skip).
    expect(found.length, `detail links on Home: ${JSON.stringify(hrefs.slice(0, 15))}`).toBeGreaterThanOrEqual(2)
    for (const href of found) {
      violations.length = 0
      const res = await page.goto(href)
      expect(res?.status() ?? 0, `${href} status`).toBeLessThan(400)
      await settle(page)
      const a = await audit(page)
      const report = JSON.stringify({ href, ...a, violations }, null, 2)
      expect(violations, `errors on ${href}\n${report}`).toEqual([])
      expect(a.overflow, `overflow ${href}\n${report}`).toBeLessThanOrEqual(1)
      expect(a.images, `images ${href}\n${report}`).toEqual([])
      expect(a.noName, `names ${href}\n${report}`).toEqual([])
      cls(a, href, report)
    }
  })

  test(`cover player controls + search + nav @ ${vp.name}`, async ({ page }) => {
    await prepare(page, vp)
    const violations = collect(page)
    await page.goto('/')
    await dismissCookies(page)
    await settle(page)
    violations.length = 0

    // Card play: queue is the section, so Next/Previous must work.
    const card = page.locator('.track-card__play-btn').first()
    await expect(card, 'Home has no playable track card').toBeVisible({ timeout: 30000 })
    const t0 = Date.now()
    await card.click()
    const bar = page.locator('.player-bar')
    await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible({ timeout: 15000 })
    const playMs = Date.now() - t0
    expect(playMs, `click-to-play ${playMs} ms (budget ${PLAY_BUDGET_MS})`).toBeLessThanOrEqual(PLAY_BUDGET_MS)
    await page.waitForTimeout(1500) // the player ignores a Pause tap inside its double-tap grace window
    await bar.getByRole('button', { name: 'Pause' }).click()
    await expect(bar.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
    await bar.getByRole('button', { name: 'Play', exact: true }).click()
    await expect(bar.getByRole('button', { name: 'Pause' })).toBeVisible()
    await page.waitForTimeout(1500)
    const before = await bar.innerText()
    await expect(bar.getByRole('button', { name: 'Next' })).toBeEnabled()
    await bar.getByRole('button', { name: 'Next' }).click()
    await expect.poll(async () => bar.innerText(), { timeout: 10000 }).not.toBe(before)
    await bar.getByRole('button', { name: 'Previous' }).click()
    await expect.poll(async () => bar.innerText(), { timeout: 10000 }).toBe(before)

    // As-you-type search (no Enter): a word from the first card title must
    // produce a result.
    const title = ((await page.locator('.track-card').first().innerText()) || '').split('\n').map((s) => s.trim()).find((s) => s.length >= 3) || ''
    expect(title, 'no card title to search for').not.toBe('')
    await page.getByRole('link', { name: 'Search', exact: true }).first().click()
    await expect(page).toHaveURL(/\/search/)
    const box = page.locator('main').getByRole('searchbox').first()
    await expect(box, 'search page searchbox').toBeVisible({ timeout: 20000 })
  await box.click()
    await box.pressSequentially(title.slice(0, 4), { delay: 60 })
    await expect(page.locator('main a[href^="/track/"], main [data-testid="search-result"]').first(), 'search-as-you-type gave no result').toBeVisible({ timeout: 8000 })

    // Every visible nav link navigates and renders (no dead link).
    await page.goto('/')
    await settle(page)
    const navHrefs = await page.$$eval('nav a[href^="/"], header a[href^="/"]', (as) =>
      [...new Set(as.filter((a) => a.getBoundingClientRect().width > 0).map((a) => a.getAttribute('href')))])
    expect(navHrefs.length, 'no visible nav links').toBeGreaterThan(0)
    for (const href of navHrefs.filter((h) => !h.startsWith('/admin')).slice(0, 12)) {
      const res = await page.goto(href)
      expect(res?.status() ?? 0, `nav link ${href}`).toBeLessThan(400)
      await expect(page.locator('main, body').first()).toBeVisible()
    }
    const real = violations.filter((v) => !AUTH_ROUTES.has('/login') || !isKnownNoise('/login', v))
    expect(real, `errors during interaction\n${real.join('\n')}`).toEqual([])
  })
}

test('signup and artist layouts are measured at 320/390/1280px', async ({ page }) => {
  const measuredViewports = [
    { name: 'mobile-320', width: 320, height: 800 },
    ...VIEWPORTS,
  ]
  for (const vp of measuredViewports) {
    await prepare(page, vp)
    const violations = collect(page)
    for (const route of ['/signup', '/artist/nandha-music']) {
      violations.length = 0
      const response = await page.goto(route)
      expect(response?.status() ?? 0, `${route} status at ${vp.width}px`).toBeLessThan(400)
      await settle(page)
      const a = await audit(page)
      const real = violations.filter((line) => !isKnownNoise(route, line))
      const report = JSON.stringify({ route, viewport: vp, ...a, violations: real }, null, 2)
      console.log(`[cover-layout] ${report}`)
      await test.info().attach(`${route.slice(1).replaceAll('/', '-')}-${vp.width}px.json`, {
        body: report,
        contentType: 'application/json',
      })
      await page.screenshot({
        path: test.info().outputPath(`${route.slice(1).replaceAll('/', '-')}-${vp.width}px.png`),
        fullPage: true,
      })
      expect(real, `console/network/page errors on ${route}\n${report}`).toEqual([])
      expect(a.csp, `CSP violations on ${route}\n${report}`).toEqual([])
      expect(a.overflow, `horizontal overflow on ${route}\n${report}`).toBeLessThanOrEqual(1)
      expect(a.h1, `exactly one h1 on ${route}\n${report}`).toBe(1)
      expect(a.cls, `CLS > ${CLS_BUDGET} on ${route} @ ${vp.width}px\n${report}`).toBeLessThanOrEqual(CLS_BUDGET)
      cls(a, `route ${route} @ ${vp.width}px`, report)
    }
  }
})

test('signup and artist layout reserves hold at 320px', async ({ page }) => {
  
  await page.setViewportSize({ width: 320, height: 700 })
  for (const route of ['/signup', '/artist']) {
    const errors = collect(page)
    await page.goto(route)
    await settle(page)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, route + ' horizontal overflow at 320px').toBeLessThanOrEqual(1)
    expect(errors, route + ' console at 320px').toEqual([])
  }
})

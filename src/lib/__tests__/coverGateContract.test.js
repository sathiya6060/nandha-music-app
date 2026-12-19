// Permanent contract for the E2E cover gate (v1.2.51): a route added to
// src/App.jsx must be listed in e2e/live-cover.spec.js, and the gate must be
// wired into CI (mock), deploy-stop (preview) and post-deploy (live).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const root = new URL('../../../', import.meta.url)
const read = (p) => readFileSync(new URL(p, root), 'utf8')
const app = read('src/App.jsx')
const spec = read('e2e/live-cover.spec.js')

function listed(name) {
  const m = spec.match(new RegExp(`export const ${name} = \\[([\\s\\S]*?)\\]`))
  return new Set([...(m?.[1] || '').matchAll(/'([^']+)'/g)].map((x) => x[1]))
}

describe('E2E cover gate covers every public route', () => {
  const publicPart = app.split('<Route path="/admin"')[0] + app.split('</Route>').slice(-1)[0]
  const routes = [...app.matchAll(/<Route path="(\/[^"]*)" element=\{([^}]*)\}/g)].map((m) => ({ path: m[1], el: m[2] }))
  const pub = routes.filter((r) => !r.path.startsWith('/admin') && r.path !== '*')
  const statics = listed('COVER_STATIC_ROUTES')
  const redirects = listed('COVER_REDIRECTS')
  const details = listed('COVER_DETAIL_PREFIXES')

  it('found the router (sanity)', () => {
    expect(pub.length).toBeGreaterThan(20)
    expect(publicPart.length).toBeGreaterThan(0)
  })
  it.each(pub.map((r) => [r.path, r.el]))('route %s is in the cover list', (path, el) => {
    if (path.includes(':')) {
      expect(details.has(path.replace(/:.*/, '')), `${path} missing from COVER_DETAIL_PREFIXES`).toBe(true)
    } else if (/Navigate/.test(el)) {
      expect(redirects.has(path), `${path} missing from COVER_REDIRECTS`).toBe(true)
    } else {
      expect(statics.has(path), `${path} missing from COVER_STATIC_ROUTES`).toBe(true)
    }
  })
})

describe('cover gate wiring', () => {
  const deploy = read('.github/workflows/deploy.yml')
  const guestProject = read('playwright.config.js')
  it('runs in PR CI (guest project, mock backend)', () => {
    expect(guestProject).toContain('**/live-cover.spec.js')
  })
  it('deploy-stop: runs against the preview BEFORE production deploy', () => {
    const iCover = deploy.indexOf('playwright.cover.config.js')
    const iProd = deploy.indexOf('Deploy to Cloudflare Pages')
    expect(iCover).toBeGreaterThan(-1)
    expect(iCover).toBeLessThan(iProd)
    expect(deploy).toMatch(/PLAYWRIGHT_BASE_URL: \$\{\{ steps\.preview\.outputs\.url \}\}/)
  })
  it('post-deploy: runs again against the live site', () => {
    const iLive = deploy.lastIndexOf('playwright.cover.config.js')
    expect(iLive).toBeGreaterThan(deploy.indexOf('Smoke test live site'))
  })
  it('the cover config refuses to run without a target', () => {
    expect(read('playwright.cover.config.js')).toContain('PLAYWRIGHT_BASE_URL is required')
  })
  it('spec keeps its strict budgets', () => {
    expect(spec).toContain('CLS_BUDGET = 0.05')
    expect(spec).toContain('PLAY_BUDGET_MS = 1500')
  })
})

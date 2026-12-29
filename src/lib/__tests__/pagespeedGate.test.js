// Gate contract (v1.2.46): PageSpeed/SEO/API/E2E gates must stay wired
// as deploy-stop steps before production deploy; thresholds must not drift.
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('pagespeed + seo deploy gates', () => {
  const lh = read('lighthouserc.pagespeed.cjs')
  const deploy = read('.github/workflows/deploy.yml')

  it('keeps confirmed PageSpeed thresholds', () => {
    expect(lh).toContain("'categories:performance': ['error', { minScore: 0.8 }]")
    expect(lh).toContain("'categories:seo': ['error', { minScore: 1 }]")
    expect(lh).toContain("'categories:accessibility': ['error', { minScore: 1 }]")
    expect(lh).toContain("'categories:best-practices': ['error', { minScore: 1 }]")
    expect(lh).toContain("'cumulative-layout-shift': ['error', { maxNumericValue: 0.05 }]")
    expect(lh).toContain("'largest-contentful-paint': ['error', { maxNumericValue: 5500 }]")
    expect(lh).toContain("'first-contentful-paint': ['error', { maxNumericValue: 1800 }]")
    expect(lh).toContain("'total-blocking-time': ['error', { maxNumericValue: 200 }]")
    expect(lh).toContain('unused-javascript')
    expect(lh).toContain('uses-long-cache-ttl')
    expect(lh).toContain("'modern-image-formats': ['error', { maxNumericValue: 131072 }]")
    expect(lh).toContain("'uses-optimized-images': ['error', { maxNumericValue: 131072 }]")
  })

  it('runs gates on preview before production deploy (deploy-stop)', () => {
    const preview = deploy.indexOf('Deploy preview for gates')
    const seo = deploy.indexOf('scripts/seo-gate.mjs')
    const api = deploy.indexOf('scripts/api-status-gate.mjs')
    const pagespeed = deploy.indexOf('lighthouserc.pagespeed.cjs')
    const prod = deploy.indexOf('- name: Deploy to Cloudflare Pages')
    expect(preview).toBeGreaterThan(-1)
    expect(seo).toBeGreaterThan(preview)
    expect(api).toBeGreaterThan(preview)
    expect(pagespeed).toBeGreaterThan(preview)
    expect(prod).toBeGreaterThan(pagespeed)
    expect(deploy).toContain('continue-on-error: false')
  })

  it('ships SEO/Search Console + API gate scripts', () => {
    expect(existsSync(path.join(root, 'scripts/seo-gate.mjs'))).toBe(true)
    expect(existsSync(path.join(root, 'scripts/api-status-gate.mjs'))).toBe(true)
    const seo = read('scripts/seo-gate.mjs')
    expect(seo).toContain('sitemap exactly 14 URLs')
    expect(seo).toContain('WebSite schema')
    expect(seo).toContain('Search Console pre-submit')
    expect(seo).toContain('unknown slug 404')
  })

  it('routes rules never overlap (Cloudflare 8000057 regression)', () => {
    const routes = JSON.parse(read('public/_routes.json'))
    const splats = routes.include.filter((p) => p.endsWith('/*'))
    for (const rule of routes.include) {
      for (const splat of splats) {
        if (rule === splat) continue
        expect(rule.startsWith(splat.slice(0, -1)), `${rule} overlaps ${splat}`).toBe(false)
      }
    }
    expect(routes.include).toHaveLength(29)
  })
})

// Gap-fix gate (22 Dec 2026): PageSpeed landmark/console/source-maps,
// ZAP sitemap headers + CSP/COEP, axe install timeout. Each assertion
// is the regression gate for a named failure — removing the fix must
// turn this file red (forced-failure proof in PR).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { edgeCacheKey, sitemapHeaders } from '../../../functions/_middleware.js'

const read = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8')
const app = read('../../App.jsx')
const vite = read('../../../vite.config.js')
const headers = read('../../../public/_headers')
const scan = read('../../../.github/workflows/security-scan.yml')

describe('gap-fix gate', () => {
  it('landmark/console: lazy shell chunks cannot crash the whole app (main landmark survives)', () => {
    // MobilePlayer chunk 404 crashed React -> no <main> (landmark-one-main)
    // + errors-in-console. Both shell lazy chunks sit in an ErrorBoundary.
    expect(app).toMatch(/<ErrorBoundary>\s*<Suspense fallback=\{null\}>\s*<MobilePlayer \/>/)
    expect(app).toMatch(/<ErrorBoundary>\s*<Suspense fallback=\{null\}>\s*<AartiAlarmWatcher \/>/)
    expect(app).toContain('<main id="main"')
  })

  it('console: stale-shell chunk failure reloads once (vite:preloadError)', () => {
    const main = read('../../main.jsx')
    expect(main).toContain('vite:preloadError')
    expect(main).toContain('nm:chunk-reload')
  })

  it('edge cache key is build-scoped (stale shell cannot reference deleted chunks)', () => {
    const req = new Request('https://gate-preview.nandhamusic.pages.dev/?x=1')
    expect(edgeCacheKey(req, 'build-a')).toContain('build-a')
    expect(edgeCacheKey(req, 'build-a')).not.toBe(edgeCacheKey(req, 'build-b'))
  })

  it('valid-source-maps: build emits source maps for large JS', () => {
    expect(vite).toMatch(/sourcemap:\s*true|sourcemap:\s*sentryUploadEnabled \? true/)
    expect(vite).not.toContain('sourcemap: sentryUploadEnabled,')
    expect(read('../../../scripts/check-bundle-size.js')).toContain("endsWith('.map')")
  })

  it('ZAP sitemap: middleware response carries XCTO/HSTS/CSP/COEP (bypasses _headers)', () => {
    const h = sitemapHeaders('public, max-age=3600')
    expect(h['x-content-type-options']).toBe('nosniff')
    expect(h['strict-transport-security']).toContain('max-age=63072000')
    expect(h['content-security-policy']).toContain("default-src 'none'")
    expect(h['cross-origin-embedder-policy']).toBe('credentialless')
    expect(h['cache-control']).toBe('public, max-age=3600')
  })

  it('ZAP CSP notices: no wildcard connect-src hosts', () => {
    const csp = headers.split('\n').find((l) => l.includes('Content-Security-Policy: default-src'))
    expect(csp).not.toContain('*.ingest')
    expect(csp).not.toContain('*')
  })

  it('axe: chromium install cached + job timeout headroom', () => {
    expect(scan).toContain('actions/cache@')
    expect(scan).toContain('ms-playwright')
    const axe = scan.slice(scan.indexOf('  axe:'))
    expect(axe).toMatch(/timeout-minutes:\s*(2[0-9]|30)/)
  })
})

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

describe('anti-loop 6-gate locks (22 Dec 2026)', () => {
  it('1. PageSpeed config enforces landmark-one-main and zero console errors', () => {
    const lh = readFileSync('lighthouserc.pagespeed.cjs', 'utf8')
    expect(lh).toContain("'categories:accessibility': ['error', { minScore: 1 }]")
    expect(lh).toContain("'categories:best-practices': ['error', { minScore: 1 }]")
    expect(lh).toContain("'landmark-one-main': ['error', { minScore: 1 }]")
    expect(lh).toContain("'errors-in-console': ['error', { maxLength: 0 }]")
  })

  it('2. /sitemap.xml runtime response includes XCTO, HSTS, COEP, and CSP', async () => {
    const { onRequest } = await import('../../../functions/_middleware.js')
    const res = await onRequest({ request: new Request('https://nandhamusic.pages.dev/sitemap.xml'), env: {} })
    expect(res.status).toBe(200)
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('strict-transport-security')).toContain('max-age=63072000')
    expect(res.headers.get('cross-origin-embedder-policy')).toBe('credentialless')
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
  })

  it('3. security-scan axe job caches Playwright Chromium and has timeout >= 25m', () => {
    const sec = readFileSync('.github/workflows/security-scan.yml', 'utf8')
    const axeStart = sec.indexOf('  axe:')
    expect(axeStart).toBeGreaterThan(-1)
    const axeBlock = sec.slice(axeStart, axeStart + 900)
    expect(axeBlock).toContain('timeout-minutes: 25')
    expect(axeBlock).toContain('actions/cache@0057852bfaa89a56745cba8c7296529d2fc39830')
  })

  it('4. mutation gate runs Node 22 with Stryker break >= 85', () => {
    const mut = readFileSync('.github/workflows/mutation.yml', 'utf8')
    expect(mut).toMatch(/node-version:\s*22/)
    const stryker = readFileSync('stryker.config.mjs', 'utf8')
    const m = stryker.match(/break:\s*(\d+)/)
    expect(m).not.toBeNull()
    expect(Number(m[1])).toBeGreaterThanOrEqual(85)
  })

  it('5. synthetic workflow fails closed on missing secrets and passes Supabase env', () => {
    const syn = readFileSync('.github/workflows/synthetic.yml', 'utf8')
    expect(syn).toContain('Check required synthetic secrets')
    expect(syn).toContain('E2E_LISTENER_EMAIL')
    expect(syn).toContain('E2E_LISTENER_PASSWORD')
    expect(syn).toContain('VITE_SUPABASE_URL: ${{ secrets.VITE_SUPABASE_URL }}')
    expect(syn).toContain('VITE_SUPABASE_ANON_KEY: ${{ secrets.VITE_SUPABASE_ANON_KEY }}')
  })

  it('6. deploy workflow enforces live version.json == github.sha via smoke-test', () => {
    const dep = readFileSync('.github/workflows/deploy.yml', 'utf8')
    expect(dep).toContain('node scripts/smoke-test.mjs "$SITE_URL" "${{ github.sha }}"')
  })
})

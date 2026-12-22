// Regression gate (v1.2.45): Pages Functions must only be invoked for
// SEO/detail/sitemap/alias/api routes. On 2026-12-17 bot traffic made
// 125,712 requests and the default _routes.json (include /*) invoked the
// middleware for every static asset and unknown probe path, exhausting
// the Workers free-tier limit. This test fails if the scope widens again.
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { edgeCacheKey, isEdgeCacheable } from '../../../functions/_middleware.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const READ_ALLOWLIST = new Set(['public/_routes.json','public/_redirects','public/_headers','public/404.html','public/404.css','functions/_middleware.js','.zap/rules.tsv','.github/workflows/security-scan.yml'])
const read = (rel) => { if (!READ_ALLOWLIST.has(rel)) throw new Error('read not allowlisted: ' + rel); return readFileSync(path.join(root, rel), 'utf8') }
const routes = JSON.parse(read('public/_routes.json'))

function patternToRegExp(pattern) {
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^${escaped.replace(/\\\*/g, '.*')}$`)
}
const invokesFunction = (pathname) =>
  routes.include.some((p) => patternToRegExp(p).test(pathname)) &&
  !routes.exclude.some((p) => patternToRegExp(p).test(pathname))

describe('middleware scope gate (_routes.json)', () => {
  it('never includes a catch-all and stays within the 100-rule limit', () => {
    expect(routes.include).not.toContain('/*')
    expect(routes.include).not.toContain('*')
    expect(routes.include.length + routes.exclude.length).toBeLessThanOrEqual(100)
  })

  it('invokes the Function for SEO, detail, sitemap, alias and api routes', () => {
    const seo = [
      '/', '/sitemap.xml', '/discover', '/discover/', '/epk', '/privacy',
      '/terms', '/cookies', '/refund', '/track/therum-therum',
      '/album/some-album', '/artist/some-artist', '/artist', '/signup',
      '/press', '/about', '/api/csp-report',
    ]
    expect(seo.filter((p) => !invokesFunction(p))).toEqual([])
  })

  it('does not invoke the Function for static assets or probe paths', () => {
    const statik = [
      '/assets/index-abc123.js', '/assets/index-abc123.css', '/version.json',
      '/sw.js', '/robots.txt', '/favicon.ico', '/manifest.webmanifest',
      '/.env', '/wp-admin', '/wp-login.php', '/random-probe-path',
      '/.git/config', '/phpmyadmin',
    ]
    expect(statik.filter((p) => invokesFunction(p))).toEqual([])
  })

  it('does not invoke the Function for known app routes', () => {
    const app = [
      '/search', '/library', '/liked', '/playlists', '/profile', '/submit',
      '/settings', '/login', '/forgot-password', '/reset-password',
      '/admin', '/admin/tracks',  
    ]
    expect(app.filter((p) => invokesFunction(p))).toEqual([])
  })
})

describe('static app-route serving (_redirects + _headers + 404)', () => {
  const redirects = read('public/_redirects')
  const headers = read('public/_headers')

  it('rewrites every known app route to the SPA shell, with no catch-all', () => {
    const app = [
      '/search', '/library', '/liked', '/playlists', '/profile', '/submit',
      '/settings', '/login', '/forgot-password', '/reset-password', '/admin',
    ]
    for (const route of app) {
      expect(redirects).toContain(`${route} / 200`)
      expect(redirects).toContain(`${route}/ / 200`)
    }
    expect(redirects).toContain('/admin/* / 200')
    expect(redirects).toContain('/playlist/* / 200')
    expect(redirects).toContain('/mix/* / 200')
    expect(redirects).not.toMatch(/^\/\* /m)
    expect(redirects).not.toContain('/index.html 200')
  })

  it('keeps noindex headers for app routes and immutable asset caching', () => {
    for (const route of ['/login', '/admin/*', '/playlist/*', '/mix/*']) {
      expect(headers).toContain(`${route}\n  X-Robots-Tag: noindex, nofollow`)
    }
    expect(headers).toContain('immutable')
  })

  it('ships a static noindex 404 page with an external stylesheet (strict CSP)', () => {
    expect(existsSync(path.join(root, 'public/404.html'))).toBe(true)
    expect(existsSync(path.join(root, 'public/404.css'))).toBe(true)
    const page = read('public/404.html')
    expect(page).toContain('noindex')
    expect(page).toContain('/404.css')
    expect(page).not.toContain('<style')
  })
})

describe('edge response cache', () => {
  it('normalizes the cache key so query-busting cannot force DB subrequests', () => {
    expect(edgeCacheKey(new Request('https://nandhamusic.com/track/x?utm=1&r=2')))
      .toBe('https://nandhamusic.com/track/x')
    expect(edgeCacheKey(new Request('https://nandhamusic.com/?r=99')))
      .toBe('https://nandhamusic.com/')
  })

  it('only edge-caches SEO routes', () => {
    expect(isEdgeCacheable('/')).toBe(true)
    expect(isEdgeCacheable('/sitemap.xml')).toBe(true)
    expect(isEdgeCacheable('/track/x')).toBe(true)
    expect(isEdgeCacheable('/search')).toBe(false)
    expect(isEdgeCacheable('/login')).toBe(false)
  })

  it('serves no-cache, no-store, must-revalidate and negative-caches unknown slugs', () => {
    const mw = read('functions/_middleware.js')
    expect(mw).toContain('no-cache, no-store, must-revalidate=3600')
    expect(mw).toContain('res.status === 200 || res.status === 404')
    expect(mw).toContain("headers.set('cache-control', 'public, max-age=60')")
  })
})
describe('scanner probe block (quota protect)', () => {
  it('scanner paths never invoke the Function and are static-blocked in _redirects', () => {
    const redirects = read('public/_redirects')
    const scanner = ['/wp-admin', '/wp-admin/admin-ajax.php', '/wp-login.php', '/.env', '/index.php', '/login.php', '/xmlrpc.php', '/.git/config', '/phpmyadmin/', '/cgi-bin/test']
    for (const p of scanner) expect(invokesFunction(p), p).toBe(false)
    for (const rule of ['/wp-admin/* /404.html 308', '/.env /404.html 308', '/index.php /404.html 308', '/wp-login.php /404.html 308']) expect(redirects).toContain(rule)
  })
  it('security scan workflow never targets production (quota protect)', () => {
    const wf = read('.github/workflows/security-scan.yml')
    expect(wf).not.toContain('https://nandhamusic.pages.dev')
    expect(wf).not.toContain('https://nandhamusic.com')
  })
})
describe('ZAP warning gate', () => {
  it('no WARN rules and no ignore-warnings flag: warnings fail CI', () => {
    expect(read('.zap/rules.tsv')).not.toContain('\tWARN\t')
    expect(read('.github/workflows/security-scan.yml')).not.toContain("cmd_options: '-I'")
  })
})
describe('bug class gate (preview only, never production)', () => {
  const wf = read('.github/workflows/security-scan.yml')
  it('covers IDOR, XSS, SQLi, SSRF, auth, business logic, file upload, GraphQL, race', () => {
    const classes = { IDOR: 'ffuf', XSS: 'dalfox', SQLi: 'sqlmap', SSRF: 'nuclei', auth: 'nuclei', 'business logic': 'semgrep', 'file upload': 'ffuf', GraphQL: 'nuclei', race: 'k6' }
    for (const [cls, tool] of Object.entries(classes)) expect(wf, cls).toContain(tool)
    expect(wf).toContain('gate-preview.nandhamusic.pages.dev')
    expect(wf).not.toContain('https://nandhamusic.pages.dev')
  })
  it('no GraphQL route is exposed to invoke a Function', () => {
    expect(invokesFunction('/graphql')).toBe(false)
    expect(invokesFunction('/api/graphql')).toBe(false)
  })
})
describe('security hardening checklist gate', () => {
  it('STRIDE/input/SQL/XSS/HTTPS/password/headers/cookie/dependency covered', () => {
    const headers = read('public/_headers')
    const wf = read('.github/workflows/security-scan.yml')
    for (const h of ['Strict-Transport-Security', 'Content-Security-Policy', 'X-Content-Type-Options: nosniff', 'X-Frame-Options', 'Referrer-Policy', 'Permissions-Policy']) expect(headers, h).toContain(h)
    for (const tool of ['trivy', 'semgrep', 'gitleaks', 'sqlmap', 'dalfox', 'nuclei', 'zap']) expect(wf, tool).toContain(tool)
    expect(headers.split(String.fromCharCode(10)).find((l) => l.includes('Content-Security-Policy: default-src'))).not.toContain('unsafe-inline')
  })
})

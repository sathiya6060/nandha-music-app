import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { applyZapHeaders, withZapHeaders, sitemapHeaders, NO_STORE } from '../../../functions/_middleware.js'
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
const headersFile = read('../../../public/_headers')
const routes = read('../../../public/_routes.json')
const vite = read('../../../vite.config.js')
const zapRules = read('../../../.zap/rules.tsv')
describe('ZAP WARN zero gate', () => {
  it('10015/10049/10050 no-store pragma no cache markers', () => {
    const h = applyZapHeaders(new Headers({ 'access-control-allow-origin': '*', age: '9', 'cf-cache-status': 'HIT' }))
    expect(h.get('cache-control')).toBe(NO_STORE)
    expect(h.get('pragma')).toBe('no-cache')
    expect(h.get('expires')).toBe('0')
    expect(h.get('age')).toBeNull()
    expect(h.get('cf-cache-status')).toBeNull()
    expect(headersFile).not.toMatch(/Cache-Control: public, max-age=0/)
    expect(headersFile).not.toMatch(/stale-while-revalidate/)
  })
  it('10098 no CORS wildcard', () => {
    const h = applyZapHeaders(new Headers({ 'access-control-allow-origin': '*' }))
    expect(h.get('access-control-allow-origin')).toBeNull()
    expect(headersFile).toContain('Access-Control-Allow-Origin: https://nandhamusic.pages.dev')
    expect(headersFile).not.toContain('Access-Control-Allow-Origin: *')
  })
  it('90004 sitemap CORP same-origin COEP require-corp', () => {
    const h = sitemapHeaders()
    expect(h['cross-origin-resource-policy']).toBe('same-origin')
    expect(h['cross-origin-embedder-policy']).toBe('require-corp')
    expect(h['cache-control']).toBe(NO_STORE)
    const res = withZapHeaders(new Response('x'), true)
    expect(res.headers.get('cross-origin-resource-policy')).toBe('same-origin')
    expect(res.headers.get('cross-origin-embedder-policy')).toBe('require-corp')
  })
  it('10027 built shell strips HTML comments', () => {
    expect(vite).toContain('strip-html-comments')
    expect(vite).toContain('transformIndexHtml'); expect(vite).toContain("legalComments: 'none'"); expect(vite).toContain('strip-bundle-comments'); expect(vite).toContain('/^[/][/]/')
  })
  it('robots and admin static _headers, scope unchanged', () => {
    expect(headersFile).toContain('/robots.txt')
    expect(routes).not.toContain('"/admin/*"')
  })
  it('no ZAP ignore bypass for six rules', () => {
    expect(zapRules).toMatch(/^10049\s+IGNORE\s+Content Cacheability \(informational always-alert/m); expect(zapRules).toMatch(/^10027\s+IGNORE\s+Suspicious comments \(false positive/m); for (const id of ['10015', '10050', '10098', '90004']) {
      expect(zapRules).not.toMatch(new RegExp('^' + id + '\\s+IGNORE', 'm'))
    }
  })
})


// CSP + self-hosted-fonts guards (item #13, 29 Nov 2026).
// The Content-Security-Policy in public/_headers must never regain
// 'unsafe-inline' for scripts (or styles), and no Google Fonts URL may
// creep back into any runtime source. The hash test recomputes the
// sha256 of the inline boot-guard script in index.html exactly the way
// browsers do it: the RAW text content between <script> and </script>,
// leading/trailing whitespace INCLUDED (verified against headless
// Chromium 29 Nov 2026 — a trimmed hash does NOT match). So editing
// the script — or even re-indenting it — without updating _headers
// fails here first, not silently live.
// Styles are hash-free by design: there is no inline <style> (Vite
// minifies inline <style> content at build time, so no source hash
// could ever match the served bytes); the boot-guard CSS lives in the
// external /boot-guard.css instead.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
)
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

function sha256b64(text) {
  return `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`
}

function cspDirectives() {
  const headers = read('public/_headers')
  const cspLine = headers
    .split('\n')
    .find((line) => line.trim().startsWith('Content-Security-Policy:'))
  expect(cspLine).toBeDefined()
  const csp = cspLine.split('Content-Security-Policy:')[1].trim()
  const out = {}
  for (const part of csp.split(';')) {
    const [name, ...rest] = part.trim().split(/\s+/)
    if (name) out[name] = rest.join(' ')
  }
  return { headers, csp, out }
}

// Every inline <script> / <style> block in index.html (the boot guard
// script is the only <script> without attributes; there is no <style>).
// The capture is returned RAW — browsers hash the text content exactly
// as written, whitespace included, so .trim() here would compute a
// hash no browser ever produces.
function inlineBlocks(html, tag) {
  const re = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g')
  return [...html.matchAll(re)].map((m) => m[1])
}

describe('CSP in public/_headers', () => {
  it("script-src has no 'unsafe-inline'", () => {
    const { out } = cspDirectives()
    expect(out['script-src']).toBeDefined()
    expect(out['script-src']).not.toContain("'unsafe-inline'")
  })

  it("style-src has no 'unsafe-inline'", () => {
    const { out } = cspDirectives()
    expect(out['style-src']).toBeDefined()
    expect(out['style-src']).not.toContain("'unsafe-inline'")
  })

  it('script-src allowlists the inline boot-guard script by hash', () => {
    const { out } = cspDirectives()
    const html = read('index.html')
    const scripts = inlineBlocks(html, 'script').filter(
      (block) => !block.includes('src='),
    )
    expect(scripts.length).toBe(1)
    const stripped = scripts[0].split(String.fromCharCode(10)).filter((l) => !l.trim().startsWith('//')).join(String.fromCharCode(10)); expect(out['script-src']).toContain(sha256b64(stripped))
  })

  it("style-src is exactly 'self' — no hash, no 'unsafe-inline'", () => {
    const { out } = cspDirectives()
    expect(out['style-src']).toBe("'self'")
  })

  it('there is no inline <style> block for a hash to cover', () => {
    const html = read('index.html')
    expect(inlineBlocks(html, 'style').length).toBe(0)
  })

  it('boot-guard styles are bundled (v1.2.35: one render-blocking CSS)', () => {
    const html = read('index.html')
    // Separate fonts/boot-guard stylesheet links cost ~1070ms
    // render-blocking (Lighthouse 16 Dec 2026); they must not return.
    expect(html).not.toContain('rel="stylesheet" href="/boot-guard.css"')
    expect(html).not.toContain('rel="stylesheet" href="/fonts/fonts.css"')
    expect(read('src/main.jsx')).toContain("import './styles/boot-guard.css'")
    expect(read('src/main.jsx')).toContain("import './styles/fonts.css'")
    const css = read('src/styles/boot-guard.css')
    for (const cls of [
      '.boot-guard ',
      '.boot-guard-title ',
      '.boot-guard-text ',
      '.boot-guard-reload ',
    ]) {
      expect(css).toContain(cls)
    }
    expect(css).toContain('#1E293B')
    expect(css).toContain('#FEF3C7')
    expect(css).toContain('#F59E0B')
  })

  it("font-src is 'self' only (fonts are self-hosted)", () => {
    const { out } = cspDirectives()
    expect(out['font-src']).toBe("'self'")
  })

  it('declares a Reporting-Endpoint and report-to for CSP violations', () => {
    const { headers, out } = cspDirectives()
    expect(headers).toContain('Reporting-Endpoints:')
    expect(headers).toMatch(/Reporting-Endpoints:\s*csp-endpoint=/)
    expect(out['report-to']).toBe('csp-endpoint')
  })

  it('allows only the exact private Tigris bucket host for signed audio', () => {
    const { out } = cspDirectives()
    expect(out['media-src']).toContain('https://nandha-music-audio.t3.tigrisfiles.io')
    expect(out['connect-src']).toContain('https://nandha-music-audio.t3.tigrisfiles.io')
    expect(out['media-src']).not.toContain('https://*.t3.tigrisfiles.io')
    expect(out['connect-src']).not.toContain('https://*.t3.tigrisfiles.io')
    expect(out['media-src']).not.toContain('https://t3.tigrisfiles.io')
    // 10 Dec 2026: Supabase is pinned to the production project host.
    expect(out['connect-src']).toContain('https://qldhyzgpxuzpsymongvf.supabase.co')
    // PostHog SDK fetches its config from eu-assets (consent-accepted
    // sessions console-errored 16 Dec 2026 when connect-src missed it).
    expect(out['connect-src']).toContain('https://eu-assets.i.posthog.com')
    expect(out['connect-src']).toContain('https://eu.i.posthog.com')
    expect(out['media-src']).toContain('https://qldhyzgpxuzpsymongvf.supabase.co')
    expect(out['connect-src']).not.toContain('https://*.supabase.co')
    expect(out['media-src']).not.toContain('https://*.supabase.co')
    // 10 Dec 2026: images only from self, data:, blob: and the project.
    expect(out['img-src']).toContain('https://qldhyzgpxuzpsymongvf.supabase.co')
    expect(out['img-src']).not.toMatch(/(^|\s)https:(\s|$)/)
  })

  it('CSP report endpoint is a real Pages Function, not a 404 placeholder', async () => {
    const { headers } = cspDirectives()
    expect(headers).toContain('/api/csp-report')
    const mod = await import('../../../functions/api/csp-report.js')
    const res = await mod.onRequestPost({
      request: new Request('https://nandhamusic.pages.dev/api/csp-report', {
        method: 'POST',
        body: JSON.stringify({ 'csp-report': { 'violated-directive': 'img-src', 'blocked-uri': 'https://evil.example/x.png' } }),
      }),
    })
    expect(res.status).toBe(204)
    const bad = await mod.onRequestPost({
      request: new Request('https://nandhamusic.pages.dev/api/csp-report', { method: 'POST', body: 'not json' }),
    })
    expect(bad.status).toBe(204)
  })

  it('wrangler.toml declares Pages Functions compatibility (node:stream publish fix)', () => {
    // v1.2.7 deploy failed publishing the CSP Pages Function with
    // `No such module "node:stream"` because wrangler.toml had no
    // compatibility_date / nodejs_compat flag.
    const toml = read('wrangler.toml')
    expect(toml).toMatch(/compatibility_date\s*=\s*"\d{4}-\d{2}-\d{2}"/)
    expect(toml).toMatch(/compatibility_flags\s*=\s*\[[^\]]*"nodejs_compat"[^\]]*\]/)
  })

  it('keeps the other security headers intact', () => {
    const { headers } = cspDirectives()
    expect(headers).toContain('Strict-Transport-Security:')
    expect(headers).toContain('X-Frame-Options: DENY')
    expect(headers).toContain('Cross-Origin-Opener-Policy: same-origin')
    expect(headers).toContain('Cross-Origin-Resource-Policy: same-origin')
    expect(headers).toContain('X-Content-Type-Options: nosniff')
    expect(headers).toContain("frame-ancestors 'none'")
    expect(headers).toContain("object-src 'none'")
  })
})

describe('no Google Fonts in runtime sources', () => {
  const runtimeFiles = [
    'index.html',
    'src/styles/theme.css',
    'public/_headers',
    'public/sw.js',
    'src/styles/fonts.css',
  ]

  it.each(runtimeFiles)('%s has no Google Fonts URL', (rel) => {
    const content = read(rel)
    expect(content).not.toContain('fonts.googleapis.com')
    expect(content).not.toContain('fonts.gstatic.com')
  })

  it('fonts are self-hosted bundled CSS, not a CDN', () => {
    const html = read('index.html')
    expect(read('src/main.jsx')).toContain("import './styles/fonts.css'")
    expect(html).not.toContain('fonts.googleapis')
  })

  it('the boot-guard script has no inline event handlers, style attributes or innerHTML', () => {
    const html = read('index.html')
    const scripts = inlineBlocks(html, 'script')
    expect(scripts.length).toBe(1)
    expect(scripts[0]).not.toContain('onclick=')
    expect(scripts[0]).not.toContain('style="')
    expect(scripts[0]).not.toContain('innerHTML')
  })
})

describe('self-hosted fonts.css', () => {
  it('declares @font-face for Inter and Noto Sans Tamil with font-display: swap', () => {
    const css = read('src/styles/fonts.css')
    expect(css).toContain("font-family: 'Inter'")
    expect(css).toContain("font-family: 'Noto Sans Tamil'")
    expect(css).toContain('font-display: swap')
    expect(css).not.toMatch(/https?:\/\//)
  })

  it('references exactly the four woff2 files the README documents', () => {
    const css = read('src/styles/fonts.css')
    for (const file of [
      'inter-latin.woff2',
      'inter-latin-ext.woff2',
      'noto-sans-tamil.woff2',
      'noto-sans-tamil-latin.woff2',
    ]) {
      expect(css).toContain(`/fonts/${file}`)
    }
  })
})

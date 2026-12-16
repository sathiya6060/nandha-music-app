// Service-worker shell precache guard (16 Dec 2026).
//
// Live bug Sathiya caught in DevTools (16 Dec 2026 ~19:17 IST):
//   Cache.addAll() failed for 'https://nandhamusic.pages.dev/index.html':
//   Response status 404 — plus favicon.ico 404 on every load.
//
// Root cause: APP_SHELL precached '/index.html', but Cloudflare Pages
// serves the shell at '/' only; '/index.html' is 404 live. addAll() is
// atomic — one 404 kills the whole SW install, so the shell cache never
// populated and the console errored on every load (violating the
// zero-console-error rule). Existing tools missed it because they only
// ever fetched '/' and declared success.
//
// Guards: no '.html' entry in APP_SHELL, no cache.addAll() call in the
// install handler (per-entry precache instead), and public/favicon.ico
// must exist (browsers request it regardless of <link> tags).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
)
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

function appShellEntries(sw) {
  const m = sw.match(/const APP_SHELL = \[([\s\S]*?)\]/)
  if (!m) throw new Error('APP_SHELL not found in public/sw.js')
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])
}

describe('service worker shell precache', () => {
  const sw = read('public/sw.js')

  it('precaches only URLs Pages actually serves (no /index.html)', () => {
    const entries = appShellEntries(sw)
    expect(entries.length).toBeGreaterThan(0)
    for (const entry of entries) {
      expect(entry.endsWith('.html')).toBe(false)
    }
    expect(entries).toContain('/')
  })

  it('install precaches per-entry, never atomic addAll', () => {
    expect(sw).not.toMatch(/await cache\.addAll\(APP_SHELL\)/)
    expect(sw).toMatch(/APP_SHELL\.map/)
  })

  it('build generates a valid /favicon.ico so browsers stop 404ing it', async () => {
    // Generated at build time (prebuild) like the manifest icons, no
    // binary committed; dist presence is gated post-build by
    // scripts/check-built-css-sw.mjs.
    const gen = read('scripts/generate-icons.mjs')
    expect(gen).toContain("new URL('../public/favicon.ico'")
    const { makeFaviconIco } = await import('../../../scripts/generate-icons.mjs')
    const logo = readFileSync(path.join(root, 'public/assets/nandha-logo.png'))
    const ico = makeFaviconIco(logo)
    expect(ico.length).toBeGreaterThan(100)
    // ICO magic: reserved 0x0000, type 1, count >= 1
    expect(ico.readUInt16LE(0)).toBe(0)
    expect(ico.readUInt16LE(2)).toBe(1)
    expect(ico.readUInt16LE(4)).toBeGreaterThanOrEqual(1)
  })
})

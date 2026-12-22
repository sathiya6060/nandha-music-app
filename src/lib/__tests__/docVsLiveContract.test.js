// Doc-vs-live contract gate (22 Dec 2026, Sathiya order).
// Root cause of repeated misses: docs were read (or not) but nothing
// FAILED when a doc went stale — README kept an old live commit,
// Design Brief kept the rejected cream-tile logo, TRD listed 2 of 4
// Edge Functions, ERD stopped at migration 011, gate list missed new
// gates. A rule in a doc is a promise; this test makes stale docs a
// CI failure. Live-only items (signed-in mobile, IDOR, ZAP, HLS,
// Tamil selector, literal console) stay UNVERIFIED in 07-PRD-Gates —
// this gate never fakes them green.
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = new URL('../../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')
const pkg = JSON.parse(read('package.json'))
const docs = {
  readme: read('docs/6docs/README.md'),
  prd: read('docs/6docs/01-PRD.md'),
  trd: read('docs/6docs/02-TRD.md'),
  flow: read('docs/6docs/03-App-Flow.md'),
  design: read('docs/6docs/04-Design-Brief.md'),
  erd: read('docs/6docs/05-Backend-Schema-ERD.md'),
  plan: read('docs/6docs/06-Implementation-Plan.md'),
  matrix: read('docs/6docs/07-PRD-Gates.md'),
  gates: read('docs/6docs/08-Gate-Rules.md'),
}

describe('doc vs live/code stays true', () => {
  it('doc version lines match package version (no stale v-state)', () => {
    for (const [name, text] of Object.entries(docs)) {
      if (name === 'readme' || name === 'matrix' || name === 'gates') continue
      const line = text.split('\n').find((l) => l.startsWith('Version:'))
      expect(line, `${name} version line`).toContain(`v${pkg.version}`)
    }
    expect(docs.readme).toContain(`v${pkg.version}`)
  })

  it('README makes no stale live-commit claim; version.json is truth', () => {
    expect(docs.readme).not.toMatch(/live [^\n]*\(`[0-9a-f]{7,}`/)
    expect(docs.readme).toContain('version.json')
  })

  it('logo rule is bare N, never tile (18 Dec permanent rule)', () => {
    expect(docs.design.toLowerCase()).toContain('bare')
    expect(docs.design.toLowerCase()).toContain('no tile')
    expect(docs.design.toLowerCase()).not.toContain('cream tile')
  })

  it('TRD lists every Edge Function that exists', () => {
    const fns = readdirSync(new URL('supabase/functions/', root), {
      withFileTypes: true,
    })
      .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
      .map((d) => d.name)
    expect(fns.length).toBeGreaterThanOrEqual(4)
    for (const fn of fns) expect(docs.trd, fn).toContain(fn)
  })

  it('security scan is preview-only everywhere, never live/disabled-stale', () => {
    for (const text of [docs.trd, docs.gates]) {
      expect(text).toContain('gate-preview')
      expect(text.toLowerCase()).not.toContain('scan the own live site')
      expect(text.toLowerCase()).not.toContain('owner disabled it')
    }
  })

  it('ERD covers the latest migration, not 001-011 only', () => {
    const migrations = readdirSync(new URL('supabase/migrations/', root))
      .filter((n) => n.endsWith('.sql'))
      .sort()
    const latest = migrations[migrations.length - 1].slice(0, 3)
    expect(docs.erd).toContain(latest)
    expect(docs.erd).not.toContain('migrations 001–011 (local copy')
  })

  it('app routes: _redirects covers all, flow map complete, aarti explicit', () => {
    const redirects = read('public/_redirects')
    for (const route of [
      '/search', '/library', '/liked', '/playlists', '/profile',
      '/settings', '/login', '/forgot-password', '/reset-password',
      '/submit', '/admin',
    ]) {
      expect(redirects, route).toContain(`${route} / 200`)
      // Direct loads must never rewrite to /index.html (308-to-Home bug).
      expect(redirects).not.toContain(`${route} /index.html`)
    }
    for (const screen of ['Discover', 'EPK', 'Profile', 'Settings']) {
      expect(docs.flow, screen).toContain(screen)
    }
    // /aarti is 404 live by design (in-shell alarm) — doc must say so,
    // so nobody "fixes" or expects a route that does not exist.
    expect(`${docs.prd}\n${docs.flow}`).toContain('no /aarti route')
  })

  it('gate list names every current gate; cover count is 50', () => {
    for (const gate of [
      'architectureComponents', 'artistPage', 'coverGateContract',
      'prRulesGate', 'adminHealth', 'clsReserves', 'middlewareScope',
      'docVsLiveContract',
    ]) {
      expect(docs.gates, gate).toContain(gate)
    }
    expect(docs.gates).not.toContain('48 tests')
  })

  it('PRD matrix has no unresolved NONE row', () => {
    expect(docs.matrix).not.toMatch(/\|\s*NONE[:\s|]/)
  })

  // CAPTCHA: owner hold 22 Dec 2026 — untouched, no gate change here.

  it('service-worker cache version agrees README vs TRD', () => {
    const v = (t) => t.match(/caches? v(\d+)/i)?.[1]
    expect(v(docs.readme)).toBeTruthy()
    expect(v(docs.readme)).toBe(v(docs.trd))
  })
})

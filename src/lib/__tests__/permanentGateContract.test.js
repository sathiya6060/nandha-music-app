// Permanent-gate contract: every E2E spec must be discovered by a
// Playwright project. A spec matching no project silently never runs
// — that is how 8 core specs stayed unproven before 5 Dec 2026.
// The credentialed live synthetic is the one deliberate exception: it
// runs from playwright.synthetic.config.js, never as a PR gate.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = new URL('../../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

describe('permanent gate spec discovery', () => {
  it('maps every e2e spec to a project (synthetic excepted)', () => {
    const config = read('playwright.config.js') + read('playwright.synthetic.config.js')
    const specs = readdirSync(new URL('e2e/', root)).filter((name) =>
      name.endsWith('.spec.js'),
    )
    expect(specs.length).toBeGreaterThan(0)
    for (const spec of specs) {
      expect(config, `${spec} is not mapped to any Playwright project`).toContain(
        spec,
      )
    }
  })

  it('keeps the signed-playback synthetic in its own config', () => {
    const synthetic = read('playwright.synthetic.config.js')
    expect(synthetic).toContain('signed-playback.spec.js')
    expect(synthetic).toContain("trace: 'off'")
    expect(synthetic).toContain('retries: 0')
  })

  it('core guest gate never skips and uses the zero-error fixture', () => {
    const spec = read('e2e/permanent-gate.spec.js')
    expect(spec).toContain("from './gate.js'")
    expect(spec).not.toMatch(/test\.skip|test\.fixme/)
  })

  it('app source has zero console calls (reportError instead)', () => {
    const walk = (dir) =>
      readdirSync(new URL(dir, root)).flatMap((name) => {
        const path = `${dir}${name}`
        if (statSync(new URL(path, root)).isDirectory()) {
          return name === '__tests__' ? [] : walk(`${path}/`)
        }
        return /\.(js|jsx)$/.test(name) ? [path] : []
      })
    for (const path of walk('src/')) {
      expect(read(path), `${path} must not call console.*`).not.toMatch(
        /console\.(log|info|debug|warn|error)\s*\(/,
      )
    }
  })

  it('e2e server serves only an indexed dist allowlist', () => {
    const server = read('scripts/e2e-server.mjs')
    expect(server).toContain('distFiles.get(path)')
    expect(server).not.toMatch(/resolve\(distDir,\s*`\.\$\{path\}`\)/)
    expect(server).not.toMatch(/join\(distDir,\s*path\)/)
  })

  it('every core spec runs under the zero console error/warning gate', () => {
    // Rule (6 Dec 2026): console zero error, zero warning — always.
    // A spec importing mock-backend directly bypasses the gate, so a
    // warning on that route would never fail CI. Synthetic live specs
    // (own config, deliberate 4xx probes) are the only exception.
    const synthetic = read('playwright.synthetic.config.js')
    const cover = read('playwright.cover.config.js')
    const specs = readdirSync(new URL('e2e/', root)).filter((name) =>
      name.endsWith('.spec.js'),
    )
    for (const spec of specs) {
      if (synthetic.includes(spec)) continue
      // The cover spec also runs against REAL deployments, where gate.js's
      // mock backend must not be installed. It carries its own zero-error
      // collector (console, pageerror, requestfailed, http>=400, CSP) and
      // is only exempt while it keeps one.
      if (cover.includes(spec)) {
        const own = read(`e2e/${spec}`)
        expect(own, `${spec} needs its own console collector`).toContain("page.on('console'")
        expect(own).toContain("page.on('pageerror'")
        expect(own).toContain("page.on('response'")
        continue
      }
      expect(
        read(`e2e/${spec}`),
        `${spec} must import test from './gate.js' (zero console gate)`,
      ).toContain("from './gate.js'")
    }
    const gate = read('e2e/gate.js')
    // Every console type is a violation, warnings included, with the
    // exact source location so a cookie warning names its emitter.
    expect(gate).toContain("page.on('console'")
    expect(gate).toContain('message.type()')
    expect(gate).toContain('location.url')
  })

  it('zero-error fixture has no allowlist', () => {
    const gate = read('e2e/gate.js')
    expect(gate).not.toMatch(/const (allowlist|ignored)|ALLOWLIST\s*=|IGNORED\s*=/)
    expect(gate).toContain('securitypolicyviolation')
    expect(gate).toContain('requestfailed')
  })
})

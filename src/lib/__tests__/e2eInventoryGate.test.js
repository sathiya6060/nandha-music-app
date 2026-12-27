import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('E2E inventory never-miss gate', () => {
  it('every e2e spec is mapped, none skipped, configs present', () => {
    const specs = readdirSync(resolve(process.cwd(), 'e2e')).filter((f) => f.endsWith('.spec.js')).sort()
    const inventory = read('docs/feature-inventory-checklist.md')
    expect(specs.length).toBeGreaterThanOrEqual(23)
    for (const spec of specs) {
      expect(inventory, spec + ' must be mapped in feature inventory').toContain('`' + spec + '`')
      const body = read('e2e/' + spec)
      expect(body, spec + ' must not skip').not.toContain('test.skip')
      expect(body, spec + ' must not fixme').not.toContain('test.fixme')
    }
    expect(read('playwright.config.js')).toContain('testDir')
    expect(read('playwright.synthetic.config.js')).toContain('retries: 0')
    expect(read('docs/permanent-gate.md')).toContain('Synthetic signed-playback never-repeat gate')
  })
})

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('Lighthouse CI gate', () => {
  it('runs lhci autorun in CI with locked category thresholds', () => {
    const ci = read('.github/workflows/ci.yml')
    const config = read('lighthouserc.cjs')
    const pkg = read('package.json')
    expect(ci).toContain('lhci autorun --config=lighthouserc.cjs')
    expect(pkg).toContain('"lighthouse": "lhci autorun --config=lighthouserc.cjs"')
    expect(config).toContain("'categories:performance': ['error', { minScore: 0.2 }]")
    expect(config).toContain("'categories:accessibility': ['error', { minScore: 0.95 }]")
    expect(config).toContain("'categories:best-practices': ['error', { minScore: 0.9 }]")
    expect(config).toContain("'categories:seo': ['error', { minScore: 0.95 }]")
  })
})

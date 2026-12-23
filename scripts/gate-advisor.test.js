/* Contract tests for the Gate Advisor (v1.2.69). Includes the
   forced-failure proof: remove the test/gate mapping -> red (fail);
   restore it -> green (no fail). */
import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
const require = createRequire(import.meta.url)
const { CATEGORIES, evaluatePr, groupFindings, renderMarkdown,
  toRdjsonl, forcedFailureProof, scanRepo } = require('./gate-advisor.cjs')

describe('gate-advisor PR suggestions', () => {
  it('fails a migration with no test/gate mapping (forced failure)', () => {
    const f = evaluatePr(['supabase/migrations/20990101000000_x.sql'], {})
    expect(f.some((x) => x.severity === 'fail' && x.category === 'security')).toBe(true)
  })
  it('goes green when the test/gate mapping is restored', () => {
    const f = evaluatePr(['supabase/migrations/20990101000000_x.sql',
      'scripts/migration-rls.test.js', 'docs/6docs/gate-advisor.md'], {})
    expect(f.some((x) => x.severity === 'fail')).toBe(false)
  })
  it('forced-failure proof passes', () => {
    expect(forcedFailureProof().ok).toBe(true)
  })
  it('warns (not fails) on runtime code without a test change', () => {
    const f = evaluatePr(['src/components/Player.tsx', 'docs/6docs/gate-advisor.md'],
      { 'src/components/Player.tsx': 'export const Player = () => null' })
    expect(f).toHaveLength(1)
    expect(f[0]).toMatchObject({ severity: 'warn', category: 'tests' })
  })
  it('fails security-sensitive code without a mapping, warns with docs only', () => {
    const f = evaluatePr(['src/lib/auth/session.ts', 'docs/6docs/gate-advisor.md'], {})
    expect(f.some((x) => x.severity === 'fail')).toBe(true)
  })
  it('fails package.json without lockfile and unpinned workflow actions', () => {
    expect(evaluatePr(['package.json'], {}).some((x) => x.severity === 'fail')).toBe(true)
    const wf = 'name: x\njobs:\n  a:\n    steps:\n      - uses: actions/checkout@v4\n'
    const f = evaluatePr(['.github/workflows/x.yml'], { '.github/workflows/x.yml': wf })
    expect(f.filter((x) => x.severity === 'fail').length).toBeGreaterThanOrEqual(3)
  })
  it('accepts a pinned, timed, least-privilege workflow', () => {
    const wf = 'name: x\npermissions:\n  contents: read\njobs:\n  a:\n    timeout-minutes: 5\n    steps:\n      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262\n'
    expect(evaluatePr(['.github/workflows/x.yml'],
      { '.github/workflows/x.yml': wf })).toHaveLength(0)
  })
  it('suggests an accessibility gate for img without alt', () => {
    const f = evaluatePr(['src/components/Cover.tsx', 'src/components/Cover.test.js',
      'docs/6docs/gate-advisor.md'], { 'src/components/Cover.tsx': '<img src="x" />' })
    expect(f.some((x) => x.category === 'accessibility' && x.severity === 'warn')).toBe(true)
  })
})

describe('gate-advisor existing-code scan + reporting', () => {
  it('groups all seven categories with exact counts', () => {
    const groups = groupFindings(evaluatePr(['src/components/Player.tsx'], {}))
    expect(Object.keys(groups)).toEqual(CATEGORIES)
    expect(groups.tests).toHaveLength(1)
    expect(groups.docs).toHaveLength(1)
  })
  it('renders markdown and rdjsonl for reviewdog', () => {
    const report = { generatedAt: '2026-12-23T00:00:00Z', scannedFiles: 3,
      codeFiles: 2, testFiles: 1, inventory: { tests: ['vitest'] },
      findings: evaluatePr(['src/components/Player.tsx'], {}) }
    const md = renderMarkdown(report, 'Gate Advisor - existing-code scan')
    expect(md).toContain('## tests (1)')
    expect(md).toContain('Existing gates detected: vitest')
    const lines = toRdjsonl(report.findings).split('\n').map((l) => JSON.parse(l))
    expect(lines[0].severity).toBe('WARNING')
    expect(lines[0].location.path).toBe('src/components/Player.tsx')
  })
  it('scans this repo and inventories existing gates (no duplicates suggested)', () => {
    const report = scanRepo(process.cwd())
    expect(report.scannedFiles).toBeGreaterThan(100)
    expect(report.inventory['dead-code']).toContain('knip')
    expect(report.inventory.tests).toContain('vitest')
    for (const c of CATEGORIES) expect(Array.isArray(report.inventory[c])).toBe(true)
  }, 30000)
  it('workflow pins Danger/reviewdog, least permissions and a timeout', () => {
    const wf = fs.readFileSync('.github/workflows/gate-advisor.yml', 'utf8')
    expect(wf).toContain('node_modules/.bin/danger')
    expect(wf).toContain('reviewdog/action-setup@d8a7baabd7f3e8544ee4dbde3ee41d0011c3a93f')
    expect(wf).toContain('timeout-minutes: 10')
    expect(wf).toContain('pull-requests: write')
    expect(wf).not.toContain('contents: write')
    for (const m of wf.matchAll(/uses:\s*([^\s#]+)/g))
      expect(m[1]).toMatch(/@[0-9a-f]{40}$/)
  })
})

describe('gate-advisor 64 exact-gate recognition (forced failure)', () => {
  const big = 'x\n'.repeat(700)
  it('performance: exact budget passes, growth or no budget fails', () => {
    const budgetTest = '{ "category": "performance", "file": "src/big.jsx", "budget": 700 } big'
    const ok = evaluatePr(['src/big.jsx', 'scripts/gate-advisor-64.contract.test.js'], { 'src/big.jsx': big, 'scripts/gate-advisor-64.contract.test.js': budgetTest })
    expect(ok.some((x) => x.category === 'performance')).toBe(false)
    const grown = evaluatePr(['src/big.jsx', 'scripts/gate-advisor-64.contract.test.js'], { 'src/big.jsx': big + 'y\n', 'scripts/gate-advisor-64.contract.test.js': budgetTest })
    expect(grown.some((x) => x.category === 'performance')).toBe(true)
    const none = evaluatePr(['src/big.jsx'], { 'src/big.jsx': big })
    expect(none.some((x) => x.category === 'performance')).toBe(true)
  })
  it('workflow: job-level permissions pass, missing job permissions fail', () => {
    const jobLevel = 'name: X\non: push\njobs:\n  a:\n    permissions:\n      contents: read\n    timeout-minutes: 5\n    runs-on: ubuntu-latest\n'
    const ok = evaluatePr(['.github/workflows/x.yml'], { '.github/workflows/x.yml': jobLevel })
    expect(ok.some((x) => x.category === 'workflow' && /permissions/.test(x.message))).toBe(false)
    const missing = 'name: X\non: push\njobs:\n  a:\n    timeout-minutes: 5\n    runs-on: ubuntu-latest\n  b:\n    permissions:\n      contents: read\n    timeout-minutes: 5\n    runs-on: ubuntu-latest\n'
    const bad = evaluatePr(['.github/workflows/x.yml'], { '.github/workflows/x.yml': missing })
    expect(bad.some((x) => x.category === 'workflow' && /permissions/.test(x.message))).toBe(true)
  })
})

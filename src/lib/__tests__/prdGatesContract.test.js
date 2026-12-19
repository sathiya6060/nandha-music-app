// The PRD gate matrix (docs/6docs/07-PRD-Gates.md) is only useful while it is
// true: every file it names as evidence must exist, and every status must be
// one of the honest words. Nothing here proves a feature works; it stops the
// matrix from naming gates that no longer exist.
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'

const root = new URL('../../../', import.meta.url)
const doc = readFileSync(new URL('docs/6docs/07-PRD-Gates.md', root), 'utf8')
const paths = [...new Set([...doc.matchAll(/`((?:e2e|src|supabase|scripts|docs|\.github)\/[A-Za-z0-9_./-]+)`/g)].map((m) => m[1]))]

describe('PRD gate matrix', () => {
  it('names evidence paths', () => {
    expect(paths.length).toBeGreaterThan(25)
  })
  it.each(paths)('evidence exists: %s', (p) => {
    expect(existsSync(new URL(p, root)), `${p} is named in 07-PRD-Gates.md but does not exist`).toBe(true)
  })
  it('every table row ends with an honest status word', () => {
    const rows = doc.split('\n').filter((l) => /^\| [A-F]\d+ /.test(l))
    expect(rows.length).toBeGreaterThanOrEqual(35)
    for (const r of rows) expect(r, r).toMatch(/GATE|PARTIAL|MANUAL|NONE|UNVERIFIED/)
  })
  it('covers every section of the PRD', () => {
    for (const s of ['## A. Roles', '## B. Scope', '## C. Success criteria', '## D. Hold', '## E. Pending', '## F. Maintenance']) {
      expect(doc).toContain(s)
    }
  })
})

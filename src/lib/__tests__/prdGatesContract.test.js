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


describe('20-row mismatch contracts (20 Dec 2026)', () => {
  const read = async (p) => (await import('node:fs')).readFileSync(p, 'utf8')
  it('B7 daily mix daypart windows exist in catalog', async () => {
    expect(await read('src/data/catalog.js')).toContain('getDaypart')
  })
  it('B11 aarti alarm save exists in Settings', async () => {
    expect(await read('src/pages/Settings.jsx')).toContain('saveAartiAlarm')
  })
  it('D4 HLS enforce flag exists in edge function', async () => {
    expect(await read('supabase/functions/get-audio-url/index.ts')).toContain('HLS_ENFORCE')
  })
  it('D1 D2 PR template carries feature checklist', async () => {
    expect((await read('.github/pull_request_template.md')).toLowerCase()).toContain('new feature')
  })
  it('D3 gate doc keeps UNVERIFIED rows honest', async () => {
    const src = await read('docs/6docs/07-PRD-Gates.md')
    expect(src).toContain('UNVERIFIED')
    expect(src).not.toContain('production-ready: yes')
  })
  it('B10 tamil lyrics sql gate exists', async () => {
    const src = await read('supabase/tests/039_tamil_lyrics.test.sql')
    expect(src).toContain("lang = 'ta'")
    expect(src).toContain('unique_violation')
  })
})

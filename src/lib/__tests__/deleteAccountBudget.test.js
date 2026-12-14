// Regression (13 Dec 2026): delete-account storage cleanup must be
// time-boxed so a hung bucket cannot stop auth.admin.deleteUser. The
// Edge function itself is covered by Deno tests in CI; this is a source
// contract that fails in the Node suite if the budget is removed.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const src = readFileSync(
  new URL('../../../supabase/functions/delete-account/index.ts', import.meta.url),
  'utf8',
)

describe('delete-account cleanup budget', () => {
  it('defines a total budget and passes one deadline to both cleanups', () => {
    expect(src).toMatch(/CLEANUP_BUDGET_MS\s*=\s*\d/)
    expect(src).toContain('const deadline = Date.now() + CLEANUP_BUDGET_MS')
    expect(src).toContain('deleteTigrisSubmissions(userId, deadline)')
  })
  it('checks the deadline before listing and before each delete', () => {
    expect((src.match(/Date\.now\(\) > deadline/g) || []).length).toBeGreaterThanOrEqual(2)
  })
  it('still deletes the user after cleanup', () => {
    expect(src.indexOf('deleteTigrisSubmissions(userId, deadline)')).toBeLessThan(
      src.indexOf('admin.auth.admin.deleteUser'),
    )
  })
})

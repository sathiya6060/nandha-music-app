import { describe, expect, it } from 'vitest'
import { evaluateFullScopeReview, FULL_SCOPE_AREAS } from '../../../scripts/check-full-scope-review.mjs'

const ACK = '- [x] Full-scope review: migrations, edge functions, lib, admin, pages, workflows, gap-register checked.'

describe('full-scope review gate', () => {
  it('passes when every area is named and checked', () => {
    expect(evaluateFullScopeReview(`Intro\n\n${ACK}`)).toEqual({
      ok: true,
      missing: [],
      reason: 'full-scope review acknowledgement covers all areas',
    })
  })

  it('fails without the acknowledgement', () => {
    const result = evaluateFullScopeReview('No acknowledgement here.')
    expect(result.ok).toBe(false)
    expect(result.missing).toEqual(FULL_SCOPE_AREAS)
  })

  it('fails when an area is omitted or unchecked', () => {
    expect(evaluateFullScopeReview('- [x] Full-scope review: migrations, lib checked.').missing).toContain('admin')
    expect(evaluateFullScopeReview('- [ ] Full-scope review: migrations, edge functions, lib, admin, pages, workflows, gap-register checked.').ok).toBe(false)
    expect(evaluateFullScopeReview('- [x] Full-scope review: migrations, edge functions, lib, admin, pages, workflows, gap-register.').missing).toContain('checked')
  })
})

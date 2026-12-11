// Review #8: the guarded 'home' track list is cached under a SHARED key
// (Redis read by every guest, localStorage on a shared device). A
// signed-in user's list carried review_note / submitted_by (hidden
// from anon by migration 026), so guests got internal review notes and
// submitter uuids. stripPrivateTrackFields is applied to everything
// written to (and read from) that shared cache.
import { describe, it, expect } from 'vitest'
import { stripPrivateTrackFields } from '../catalogMappers.js'

describe('stripPrivateTrackFields (review #8)', () => {
  it('removes reviewNote / submittedBy / reviewStatus and keeps the rest', () => {
    const list = [
      {
        id: 'vaazhvinil-orumurayenum',
        titleEn: 'Vaazhvinil Orumurayenum',
        reviewNote: 'internal note',
        submittedBy: '11111111-2222-3333-4444-555555555555',
        reviewStatus: 'approved',
        plays: 3,
      },
    ]
    const out = stripPrivateTrackFields(list)
    expect(out).toEqual([
      { id: 'vaazhvinil-orumurayenum', titleEn: 'Vaazhvinil Orumurayenum', plays: 3 },
    ])
    // The source list is not mutated (the signed-in query owns it).
    expect(list[0].reviewNote).toBe('internal note')
  })

  it('passes non-lists and bad entries through unchanged', () => {
    expect(stripPrivateTrackFields(null)).toBeNull()
    expect(stripPrivateTrackFields(undefined)).toBeUndefined()
    expect(stripPrivateTrackFields([null, 1])).toEqual([null, 1])
  })
})

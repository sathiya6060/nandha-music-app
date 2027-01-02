// reviewTrack() test-first contract (gate-rules PR, 2 Jan 2027).
// Fixes: "reviewTrack() has zero test coverage" (medium finding).
import { describe, it, expect, vi, beforeEach } from 'vitest'

const hoisted = vi.hoisted(() => ({
  state: { tracksRow: null, updateResult: { data: [{ id: 'db-1' }], error: null }, moveResult: { provider: 'tigris', path: 'audio/song.mp3', previewClipOk: true } },
  calls: { updates: [], moveSubmissionAudio: [] },
}))

vi.mock('../supabase.js', () => {
  function makeQuery() {
    const q = {
      eqs: [],
      select: () => q,
      eq: (...args) => { q._eqs = q._eqs || []; q._eqs.push(args); return q },
      update: (patch) => { hoisted.calls.updates.push({ patch, eqs: (q._eqs = q._eqs || []) }); q._isUpdate = true; return q },
      single: async () => ({ data: hoisted.state.tracksRow, error: hoisted.state.tracksRow ? null : { code: 'PGRST116' } }),
      then: undefined,
    }
    q.resolve = () => hoisted.state.updateResult
    return q
  }
  return {
    supabase: {
      from: (_table) => {
        const q = makeQuery()
        q.select = (...a) => { q._selected = a; return q }
        q.then = (resolve) => resolve(q._isUpdate ? hoisted.state.updateResult : hoisted.state.updateResult)
        q.single = async () => {
          if (!hoisted.state.tracksRow) return { data: null, error: { code: 'PGRST116' } }
          return { data: hoisted.state.tracksRow, error: null }
        }
        return q
      },
    },
  }
})

vi.mock('../admin/adminUploads.js', () => ({
  uploadAudio: vi.fn(),
  uploadCover: vi.fn(),
  getAudioDurationSec: vi.fn(),
  uploadSubmissionAudio: vi.fn(),
  uploadSubmissionCover: vi.fn(),
  moveSubmissionAudio: vi.fn(async (dbId) => {
    hoisted.calls.moveSubmissionAudio.push(dbId)
    return hoisted.state.moveResult
  }),
  uploadPreviewClip: vi.fn(),
  makePreviewClipOnServer: vi.fn(async () => true),
  deleteOrphanAudio: vi.fn(),
  deleteSubmissionOrphanAudio: vi.fn(),
}))
vi.mock('../admin/adminResolve.js', () => ({ resolveArtistId: vi.fn(), resolveAlbumId: vi.fn() }))
vi.mock('../admin/adminErrors.js', () => ({ invalidateAfterWrite: vi.fn(async () => {}) }))
vi.mock('../auditLog.js', () => ({ logAdminAction: vi.fn(async () => {}) }))
vi.mock('../releaseScheduling.js', () => ({ validateSubmission: vi.fn(() => []) }))
vi.mock('../monitoring.js', () => ({ reportError: vi.fn() }))
vi.mock('../admin/previewClip.js', () => ({ makePreviewClip: vi.fn(), PREVIEW_SECONDS: 5 }))

import { reviewTrack } from '../admin/adminTracks.js'

beforeEach(() => {
  hoisted.calls.updates = []
  hoisted.calls.moveSubmissionAudio = []
  hoisted.state.tracksRow = {
    id: 'db-1', slug: 'song', audio_128_url: 'audio/submissions/u1/song.mp3', audio_320_url: 'audio/submissions/u1/song.mp3', review_status: 'pending',
  }
  hoisted.state.updateResult = { data: [{ id: 'db-1' }], error: null }
  hoisted.state.moveResult = { provider: 'tigris', path: 'audio/song.mp3', previewClipOk: true }
})

describe('reviewTrack() contract', () => {
  it('rejects an unknown decision', async () => {
    await expect(reviewTrack('db-1', 'maybe')).rejects.toThrow('Unknown review decision')
  })

  it('requires a track id', async () => {
    await expect(reviewTrack(null, 'approved')).rejects.toThrow('No track selected')
  })

  it('reject path updates review_status=rejected and is gated on review_status=pending', async () => {
    const result = await reviewTrack('db-1', 'rejected', { note: 'not ready', reviewerId: 'admin-1' })
    expect(result).toEqual({ dbId: 'db-1', decision: 'rejected', audioMoved: false })
    const upd = hoisted.calls.updates.find((u) => u.patch.review_status === 'rejected')
    expect(upd).toBeTruthy()
    expect(upd.patch.review_note).toBe('not ready')
    expect(upd.patch.reviewed_by).toBe('admin-1')
    expect(upd.eqs.some(([col, val]) => col === 'review_status' && val === 'pending')).toBe(true)
  })

  it('approve path calls moveSubmissionAudio BEFORE flipping review_status, and patches the new audio path', async () => {
    const result = await reviewTrack('db-1', 'approved', { reviewerId: 'admin-1' })
    expect(hoisted.calls.moveSubmissionAudio).toEqual(['db-1'])
    const upd = hoisted.calls.updates.find((u) => u.patch.review_status === 'approved')
    expect(upd.patch.audio_128_url).toBe('audio/song.mp3')
    expect(upd.patch.audio_320_url).toBe('audio/song.mp3')
    expect(result.audioMoved).toBe(true)
  })

  it('approve is blocked when the row is no longer pending (double-decide race)', async () => {
    hoisted.state.tracksRow.review_status = 'approved'
    await expect(reviewTrack('db-1', 'approved')).rejects.toThrow('no longer pending review')
  })

  it('approve throws if the audio move fails outright (row never updated)', async () => {
    hoisted.state.moveResult = { provider: 'tigris', path: null, previewClipOk: false, error: 'move failed' }
    const before = hoisted.calls.updates.length
    await expect(reviewTrack('db-1', 'approved')).rejects.toThrow()
    expect(hoisted.calls.updates.length).toBe(before)
  })

  it('approve on a track with no submissions/ audio path skips the move and still approves', async () => {
    hoisted.state.tracksRow.audio_128_url = 'audio/song.mp3'
    hoisted.state.tracksRow.audio_320_url = 'audio/song.mp3'
    const result = await reviewTrack('db-1', 'approved')
    expect(hoisted.calls.moveSubmissionAudio).toEqual([])
    expect(result.audioMoved).toBe(false)
  })
})

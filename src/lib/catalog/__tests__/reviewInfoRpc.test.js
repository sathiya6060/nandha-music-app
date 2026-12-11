// Migration 029 (review #6): review_note / submitted_by / reviewed_*
// are no longer selectable on public.tracks by signed-in users. The
// catalog selects public columns only and merges the review fields
// from rpc('tracks_review_info') — signed-in callers only, and any RPC
// failure leaves the fields empty instead of throwing.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const TRACK_UUID = '11111111-2222-3333-4444-555555555555'
const ARTIST_UUID = '22222222-3333-4444-5555-666666666666'
const USER_UUID = '99999999-8888-7777-6666-555555555555'

const mockDb = vi.hoisted(() => ({
  session: null,
  rpcCalls: [],
  rpcResult: { data: [], error: null },
  selects: [],
}))

vi.mock('../../supabase.js', () => {
  function makeBuilder(table) {
    const builder = {
      select(columns) {
        if (table === 'tracks') mockDb.selects.push(columns)
        return builder
      },
      eq() { return builder },
      order() { return builder },
      in() { return builder },
      limit() { return builder },
      maybeSingle() {
        builder._single = true
        return builder
      },
      then(resolve, reject) {
        let result = { data: [], error: null }
        if (table === 'tracks') {
          const row = {
            id: TRACK_UUID,
            slug: 'new-song',
            title_en: 'New Song',
            artist_id: ARTIST_UUID,
            status: 'draft',
            review_status: 'rejected',
          }
          result = { data: builder._single ? row : [row], error: null }
        } else if (table === 'artists') {
          result = { data: [{ id: ARTIST_UUID, name: 'Nandha Music' }], error: null }
        }
        return Promise.resolve(result).then(resolve, reject)
      },
    }
    return builder
  }
  return {
    isSupabaseConfigured: true,
    supabase: {
      from: (table) => makeBuilder(table),
      auth: { getSession: async () => ({ data: { session: mockDb.session }, error: null }) },
      rpc: async (name, args) => {
        mockDb.rpcCalls.push([name, args])
        if (mockDb.rpcResult instanceof Error) throw mockDb.rpcResult
        return mockDb.rpcResult
      },
    },
  }
})

import { fetchTracks, fetchTrack } from '../catalogFetch.js'
import { clearCatalogRowCache } from '../catalogState.js'

beforeEach(() => {
  clearCatalogRowCache()
  mockDb.session = null
  mockDb.rpcCalls = []
  mockDb.rpcResult = { data: [], error: null }
  mockDb.selects = []
})

describe('tracks review fields via tracks_review_info (029)', () => {
  it('never selects the review columns on tracks', async () => {
    await fetchTracks({ publishedOnly: false })
    expect(mockDb.selects.length).toBeGreaterThan(0)
    for (const columns of mockDb.selects) {
      for (const hidden of ['review_note', 'submitted_by', 'reviewed_by', 'reviewed_at']) {
        expect(columns).not.toContain(hidden)
      }
    }
  })

  it('guests never call the RPC', async () => {
    const [track] = await fetchTracks({ publishedOnly: false })
    expect(mockDb.rpcCalls).toEqual([])
    expect(track.reviewNote).toBe('')
    expect(track.submittedBy).toBeNull()
  })

  it('merges the review fields for a signed-in admin / owner', async () => {
    mockDb.session = { user: { id: USER_UUID } }
    mockDb.rpcResult = {
      data: [{ id: TRACK_UUID, review_status: 'rejected', review_note: 'Audio is clipped', submitted_by: USER_UUID, reviewed_by: null, reviewed_at: null }],
      error: null,
    }
    const [track] = await fetchTracks({ publishedOnly: false })
    expect(mockDb.rpcCalls).toEqual([['tracks_review_info', { p_tracks: [TRACK_UUID] }]])
    expect(track.reviewNote).toBe('Audio is clipped')
    expect(track.submittedBy).toBe(USER_UUID)

    const single = await fetchTrack('new-song')
    expect(single.reviewNote).toBe('Audio is clipped')
  })

  it('published lists do not call the RPC', async () => {
    mockDb.session = { user: { id: USER_UUID } }
    await fetchTracks()
    expect(mockDb.rpcCalls).toEqual([])
  })

  it('an RPC error or throw leaves the fields empty and never throws', async () => {
    mockDb.session = { user: { id: USER_UUID } }
    mockDb.rpcResult = { data: null, error: { code: 'PGRST202', message: 'function does not exist' } }
    const [track] = await fetchTracks({ publishedOnly: false })
    expect(track.reviewNote).toBe('')
    expect(track.submittedBy).toBeNull()

    clearCatalogRowCache()
    mockDb.rpcResult = new Error('network down')
    const single = await fetchTrack('new-song')
    expect(single).not.toBeNull()
    expect(single.reviewNote).toBe('')
  })
})

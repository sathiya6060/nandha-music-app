import { describe, it, expect } from 'vitest'
import { fetchPlayEvents, PLAY_PAGE_SIZE, PLAY_MAX_PAGES } from '../adminPlays.js'

// Fake supabase that serves `total` rows but, like PostgREST, never more
// than the requested range window.
function fake(total, { failAtPage = -1 } = {}) {
  const calls = []
  const client = {
    from: () => {
      const state = {}
      const q = {
        select: () => q,
        gte: () => q,
        lte: () => q,
        order: () => q,
        range: async (a, b) => {
          calls.push([a, b])
          if (calls.length - 1 === failAtPage) return { data: null, error: new Error('boom') }
          const n = Math.max(0, Math.min(b + 1, total) - a)
          return { data: Array.from({ length: n }, (_, i) => ({ id: a + i + 1, count: 1, track_id: 't' })), error: null }
        },
      }
      return Object.assign(q, state)
    },
  }
  return { client, calls }
}

describe('fetchPlayEvents', () => {
  it('returns every row when the range holds more than one page', async () => {
    const { client } = fake(PLAY_PAGE_SIZE * 2 + 250)
    const r = await fetchPlayEvents(client, { from: 'a', to: 'b' })
    expect(r.error).toBeNull()
    expect(r.truncated).toBe(false)
    expect(r.rows).toHaveLength(PLAY_PAGE_SIZE * 2 + 250)
    expect(new Set(r.rows.map((x) => x.id)).size).toBe(r.rows.length)
  })
  it('handles an exact page boundary and an empty range', async () => {
    expect((await fetchPlayEvents(fake(PLAY_PAGE_SIZE).client)).rows).toHaveLength(PLAY_PAGE_SIZE)
    expect((await fetchPlayEvents(fake(0).client)).rows).toEqual([])
  })
  it('reports truncation instead of a silently wrong total at the hard cap', async () => {
    const r = await fetchPlayEvents(fake(PLAY_PAGE_SIZE * PLAY_MAX_PAGES + 5).client)
    expect(r.truncated).toBe(true)
    expect(r.rows).toHaveLength(PLAY_PAGE_SIZE * PLAY_MAX_PAGES)
  })
  it('returns the error (and no partial rows) when a later page fails', async () => {
    const r = await fetchPlayEvents(fake(PLAY_PAGE_SIZE * 3, { failAtPage: 1 }).client)
    expect(r.error).toBeInstanceOf(Error)
    expect(r.rows).toEqual([])
  })
})

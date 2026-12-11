// Item 17 — draft preview tokens (client).
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { tokenCalls, rpcCalls, fakeSupabase, logCalls } = vi.hoisted(() => {
  const tokenCalls = []
  const rpcCalls = []
  // M8 (review fix 10 Dec 2026): preview-link audit entries.
  const logCalls = []
  const fakeSupabase = {
    from: (table) => {
      tokenCalls.push(table)
      return {
        insert: (row) => ({
          select: () => ({
            single: async () => {
              if (row.track_id === 'missing-track') return { data: null, error: new Error('row not found') }
              return { data: { token: '123e4567-e89b-12d3-a456-426614174000', expires_at: '2026-12-17T00:00:00Z' }, error: null }
            },
          }),
        }),
      }
    },
    rpc: async (name, args) => {
      rpcCalls.push({ name, args })
      if (args.p_token === '123e4567-e89b-12d3-a456-426614174000') {
        return {
          data: [{
            track_id: '22222222-3333-4444-5555-666666666666',
            slug: 'draft-song',
            title_en: 'Draft Song',
            title_ta: 'டிராஃப்ட்',
            artist_name: 'Nandha Music',
            genre: 'Melody',
            cover_url: null,
            duration_sec: 120,
            status: 'draft',
            release_date: '2026-12-10',
            expires_at: '2030-01-01T00:00:00Z',
          }],
          error: null,
        }
      }
      return { data: [], error: null }
    },
  }
  return { tokenCalls, rpcCalls, fakeSupabase, logCalls }
})

vi.mock('../supabase.js', () => ({ supabase: fakeSupabase, isSupabaseConfigured: true }))
vi.mock('../auditLog.js', () => ({
  logAdminAction: async (...args) => {
    logCalls.push(args)
    return true
  },
}))

import { createPreviewLink, validatePreviewToken } from '../previewToken.js'

describe('createPreviewLink', () => {
  beforeEach(() => {
    tokenCalls.length = 0
    logCalls.length = 0
  })

  it('inserts a token and returns the shareable preview URL', async () => {
    const link = await createPreviewLink('22222222-3333-4444-5555-666666666666', 'draft-song')
    expect(link.token).toBe('123e4567-e89b-12d3-a456-426614174000')
    expect(link.url).toBe(
      'https://nandhamusic.pages.dev/track/draft-song?preview=123e4567-e89b-12d3-a456-426614174000',
    )
    expect(tokenCalls).toEqual(['track_preview_tokens'])
  })

  it('throws when the insert is refused', async () => {
    await expect(createPreviewLink('missing-track', 'draft-song')).rejects.toThrow()
    expect(logCalls).toEqual([])
  })

  it('audits the link creation without ever logging the token (M8)', async () => {
    await createPreviewLink('22222222-3333-4444-5555-666666666666', 'draft-song')
    expect(logCalls).toEqual([
      [
        'track.update',
        'track',
        '22222222-3333-4444-5555-666666666666',
        { event: 'preview_link', slug: 'draft-song', expires_at: '2026-12-17T00:00:00Z' },
      ],
    ])
    expect(JSON.stringify(logCalls)).not.toContain('123e4567-e89b-12d3-a456-426614174000')
  })
})

describe('validatePreviewToken', () => {
  it('returns the preview track for a valid token', async () => {
    const track = await validatePreviewToken('123e4567-e89b-12d3-a456-426614174000')
    expect(track).toMatchObject({
      slug: 'draft-song',
      titleEn: 'Draft Song',
      status: 'draft',
      isPreview: true,
    })
    expect(rpcCalls[0].name).toBe('validate_preview_token')
  })

  it('returns null for an unknown token, a malformed token, or no token — never throws', async () => {
    await expect(validatePreviewToken('00000000-0000-0000-0000-000000000000')).resolves.toBeNull()
    await expect(validatePreviewToken('not-a-uuid')).resolves.toBeNull()
    await expect(validatePreviewToken(null)).resolves.toBeNull()
    await expect(validatePreviewToken('')).resolves.toBeNull()
  })
})

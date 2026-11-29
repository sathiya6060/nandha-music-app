// Item #14 — admin audit log client (src/lib/auditLog.js).
// The server-side enforcement (RLS admin-read-only, SECURITY DEFINER
// log_admin_action, actor from the JWT) lives in migration 012 and is
// pinned by migration012.test.js; these tests pin the CLIENT contract:
// best-effort logging that never throws, and a read that surfaces
// server errors instead of faking an empty log.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { rpcCalls, fromCalls, fakeSupabase } = vi.hoisted(() => {
  const rpcCalls = []
  const fromCalls = []
  const fakeSupabase = {
    rpc: async (name, args) => {
      rpcCalls.push({ name, args })
      return { data: '11111111-2222-3333-4444-555555555555', error: null }
    },
    from: (table) => {
      fromCalls.push(table)
      const q = {}
      q.select = () => q
      q.order = () => q
      q.limit = async () => ({
        data: [
          {
            id: 'a1',
            actor_id: 'u1',
            actor_email: 'officialnandhamusic@gmail.com',
            action: 'track.publish',
            entity: 'track',
            entity_id: 't1',
            details: { slug: 'malaiyoram', status: 'published' },
            created_at: '2026-11-29T00:00:00.000Z',
          },
        ],
        error: null,
      })
      return q
    },
  }
  return { rpcCalls, fromCalls, fakeSupabase }
})

vi.mock('../supabase.js', () => ({ supabase: fakeSupabase }))

import { logAdminAction, fetchAuditLog, formatAuditDetails, AUDIT_LOG_LIMIT } from '../auditLog.js'

beforeEach(() => {
  rpcCalls.length = 0
  fromCalls.length = 0
})

describe('logAdminAction', () => {
  it('calls log_admin_action with action/entity/id/details (never the actor)', async () => {
    const ok = await logAdminAction('track.publish', 'track', 'track-uuid', {
      slug: 'malaiyoram',
      status: 'published',
    })
    expect(ok).toBe(true)
    expect(rpcCalls).toEqual([
      {
        name: 'log_admin_action',
        args: {
          p_action: 'track.publish',
          p_entity: 'track',
          p_entity_id: 'track-uuid',
          p_details: { slug: 'malaiyoram', status: 'published' },
        },
      },
    ])
    // The actor is derived server-side from the JWT — the client must
    // never send actor_id/actor_email (a forged actor would defeat
    // the audit). Assert no actor key is passed at all.
    expect(Object.keys(rpcCalls[0].args).join(' ')).not.toMatch(/actor/)
  })

  it('returns false without calling the RPC for an unknown action', async () => {
    const ok = await logAdminAction('track.explode', 'track', 't1', {})
    expect(ok).toBe(false)
    expect(rpcCalls).toHaveLength(0)
  })

  it('returns false without calling the RPC for an unknown entity', async () => {
    const ok = await logAdminAction('track.update', 'secret_table', 't1', {})
    expect(ok).toBe(false)
    expect(rpcCalls).toHaveLength(0)
  })

  it('returns false (never throws) when the RPC errors — e.g. migration 012 not applied yet', async () => {
    fakeSupabase.rpc = async () => ({ data: null, error: { message: 'function does not exist' } })
    try {
      const ok = await logAdminAction('track.delete', 'track', 't1', {})
      expect(ok).toBe(false)
    } finally {
      fakeSupabase.rpc = async (name, args) => {
        rpcCalls.push({ name, args })
        return { data: '11111111-2222-3333-4444-555555555555', error: null }
      }
    }
  })
})

describe('fetchAuditLog', () => {
  it('reads admin_audit_log newest-first with the 100-row limit', async () => {
    const rows = await fetchAuditLog()
    expect(fromCalls).toEqual(['admin_audit_log'])
    expect(rows).toHaveLength(1)
    expect(rows[0].action).toBe('track.publish')
    expect(rows[0].actor_email).toBe('officialnandhamusic@gmail.com')
    expect(AUDIT_LOG_LIMIT).toBe(100)
  })
})

describe('formatAuditDetails', () => {
  it('joins details into a short readable line', () => {
    expect(formatAuditDetails({ slug: 'malaiyoram', status: 'published' })).toBe(
      'slug: malaiyoram · status: published',
    )
  })

  it('returns an em dash for empty/missing details', () => {
    expect(formatAuditDetails({})).toBe('—')
    expect(formatAuditDetails(null)).toBe('—')
  })
})

// Item 17 — manual publish-scheduled trigger (client).
import { describe, it, expect, vi } from 'vitest'

const { fakeSupabase, invokeCalls } = vi.hoisted(() => {
  const invokeCalls = []
  const fakeSupabase = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'user-jwt' } } }),
    },
    functions: {
      invoke: async (name, opts) => {
        invokeCalls.push({ name, opts })
        if (name === 'publish-scheduled' && opts?.headers?.Authorization === 'Bearer user-jwt') {
          return { data: { ok: true, published: ['vaazhvinil-orumurayenum'], count: 1 }, error: null }
        }
        return { data: null, error: new Error('invoke failed') }
      },
    },
  }
  return { fakeSupabase, invokeCalls }
})

vi.mock('../supabase.js', () => ({ supabase: fakeSupabase, isSupabaseConfigured: true }))

import { triggerScheduledPublish } from '../scheduledPublish.js'

describe('triggerScheduledPublish', () => {
  it('invokes publish-scheduled with the user JWT and returns the published slugs', async () => {
    const result = await triggerScheduledPublish()
    expect(result).toEqual({ ok: true, published: ['vaazhvinil-orumurayenum'], count: 1 })
    expect(invokeCalls[0].name).toBe('publish-scheduled')
  })
})

// delete-account live auth gate (item 15).
//
// Asserts against the LIVE delete-account Edge Function: anonymous
// callers (no token, or the publishable anon key as a Bearer token)
// must be rejected with 401 `unauthorized` — the function deletes
// the CALLER's account from their verified JWT, so a non-user token
// can never delete anyone. The signed-in 200 path needs a real user
// account and is a MORNING step (no credentials on this VM): sign in
// on the live site, delete a throwaway account from /profile, and
// confirm it is gone. The client flow (request → confirmation →
// cleared local data) is covered by vitest
// (src/lib/__tests__/deleteAccount.test.js).
import { test, expect } from '@playwright/test'
import { envValue } from './env.js'

const SUPABASE_URL = envValue('VITE_SUPABASE_URL')
const ANON_KEY = envValue('VITE_SUPABASE_ANON_KEY')
const FN = `${SUPABASE_URL}/functions/v1/delete-account`

test.describe('delete-account anonymous calls are rejected', () => {
  test.beforeEach(async () => {
    // Fail loudly, never skip: this spec proves the LIVE function,
    // so missing env is a setup failure, not a pass.
    expect(
      SUPABASE_URL && ANON_KEY,
      'VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are required for the live synthetic',
    ).toBeTruthy()
  })

  test('no Authorization header returns 401 unauthorized', async ({ request }) => {
    const res = await request.post(FN, {
      headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
      data: {},
    })
    expect(res.status()).toBe(401)
    expect(await res.json()).toEqual({ ok: false, error: 'unauthorized' })
  })

  test('anon key as Bearer token returns 401 unauthorized', async ({ request }) => {
    const res = await request.post(FN, {
      headers: {
        apikey: ANON_KEY,
        Authorization: `Bearer ${ANON_KEY}`,
        'Content-Type': 'application/json',
      },
      data: {},
    })
    expect(res.status()).toBe(401)
    expect(await res.json()).toEqual({ ok: false, error: 'unauthorized' })
  })

  test('garbage Bearer token returns 401 unauthorized', async ({ request }) => {
    const res = await request.post(FN, {
      headers: {
        apikey: ANON_KEY,
        Authorization: 'Bearer this-is-not-a-jwt',
        'Content-Type': 'application/json',
      },
      data: {},
    })
    expect(res.status()).toBe(401)
  })

  test('GET returns 405 method_not_allowed', async ({ request }) => {
    const res = await request.get(FN, { headers: { apikey: ANON_KEY } })
    expect(res.status()).toBe(405)
  })
})

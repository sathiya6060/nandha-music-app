// redis-cache auth E2E (PR #19, N1 / C3 residual).
//
// Asserts against the LIVE redis-cache Edge Function: anonymous
// SET/DEL must be rejected with 401. The app-side contract (signed-in
// JWT on every write-proxy call) is covered by vitest
// (src/lib/__tests__/redisGuard.test.js); the signed-in 200 path is
// covered by the Deno test
// (supabase/functions/redis-cache/index.test.ts) — this spec is the
// live proof that the DEPLOYED function enforces the rule.
//
// These tests call the function directly (page.request) and never load
// the app, so they do NOT use detectMode(): they skip only when there
// is no anon key to call with — i.e. in CI, where there is no .env.
// They read VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY from
// process.env or the repo-root .env. The anon key is the public
// publishable key (safe in client code by design); it is only ever
// used here as the anonymous caller under test.
//
// NOTE: these tests FAIL until the new function code is deployed —
// deploy the function first, then run the suite.
import { test, expect } from '@playwright/test'
import { readFileSync, existsSync } from 'node:fs'

function envValue(name) {
  if (process.env[name]) return process.env[name]
  const envPath = new URL('../.env', import.meta.url)
  if (!existsSync(envPath)) return null
  const line = readFileSync(envPath, 'utf8')
    .split('\n')
    .find((l) => l.startsWith(`${name}=`))
  return line ? line.slice(name.length + 1).trim() : null
}

const SUPABASE_URL = envValue('VITE_SUPABASE_URL')
const ANON_KEY = envValue('VITE_SUPABASE_ANON_KEY')
const HOME_KEY = 'nandha:nandha-cache-v1:home'
// Deliberately SCHEMA-INVALID home-feed value (an object, not an array
// of tracks). The auth check runs BEFORE schema validation, so an
// anonymous caller still gets 401 from the fixed function — while the
// old function answers 400 without writing anything. A valid value
// would POISON the live home feed for its TTL on the old function
// (this test runs against the live function), so the value must stay
// invalid here. The valid-value matrix is covered by the Deno test.
const INVALID_VALUE = '{"not":"a track array"}'

test.describe('redis-cache anonymous writes are rejected', () => {
  test.beforeEach(async () => {
    test.skip(
      !SUPABASE_URL || !ANON_KEY,
      'needs the anon key (skipped in CI, where there is no .env)',
    )
  })

  test('anonymous SET returns 401', async ({ request }) => {
    const res = await request.post(
      `${SUPABASE_URL}/functions/v1/redis-cache`,
      {
        headers: {
          apikey: ANON_KEY,
          Authorization: `Bearer ${ANON_KEY}`,
          'Content-Type': 'application/json',
        },
        data: { op: 'set', key: HOME_KEY, value: INVALID_VALUE, ttlSeconds: 60 },
      },
    )
    expect(res.status()).toBe(401)
  })

  test('anonymous DEL returns 401', async ({ request }) => {
    const res = await request.post(
      `${SUPABASE_URL}/functions/v1/redis-cache`,
      {
        headers: {
          apikey: ANON_KEY,
          Authorization: `Bearer ${ANON_KEY}`,
          'Content-Type': 'application/json',
        },
        data: { op: 'del', keys: [HOME_KEY] },
      },
    )
    expect(res.status()).toBe(401)
  })
})

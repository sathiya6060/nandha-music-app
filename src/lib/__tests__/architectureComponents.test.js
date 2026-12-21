// Full architecture component gate (22 Dec 2026, Sathiya order).
// Architecture is main: every component must stay connected to the
// app, and a silent disconnect is a FAIL — Redis went unknown/flaky
// three times while gates stayed green because nothing asserted the
// wiring itself. This contract pins each component end to end:
// Redis, Supabase, Edge Functions, storage, auth, playback, monitor
// heartbeat, and the CI/deploy gates that prove them. Removing or
// unwiring any one fails this test in CI before merge.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = new URL('../../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')
const has = (path) => existsSync(new URL(path, root))

describe('architecture components stay connected', () => {
  it('Redis: edge write proxy + guard + catalog read path + health probe', () => {
    const edge = read('supabase/functions/redis-cache/index.ts')
    expect(edge).toContain('UPSTASH_REDIS_REST_URL')
    expect(edge).toContain('UPSTASH_REDIS_REST_TOKEN')
    expect(has('supabase/functions/redis-cache/index.test.ts')).toBe(true)
    // Browser writes go through the proxy, never direct to Upstash.
    expect(read('src/lib/redisGuard.js')).toContain("'redis-cache'")
    // Home/catalog reads actually use the guarded cache tier.
    expect(read('src/lib/catalog/catalogHooks.js')).toContain(
      "from '../redisGuard.js'",
    )
    expect(read('src/lib/cache.js')).toContain('redisDelViaProxy')
    // Admin health must keep a visible Redis heartbeat.
    expect(read('src/admin/lib/adminHealth.js')).toContain('redis')
    // CI runs the redis-cache edge tests.
    expect(read('.github/workflows/ci.yml')).toContain(
      'supabase/functions/redis-cache/index.test.ts',
    )
  })

  it('Supabase: client, catalog, migrations with RLS', () => {
    expect(read('src/lib/supabase.js')).toContain(
      "from '@supabase/supabase-js'",
    )
    expect(read('src/lib/supabase.js')).toContain('createClient(')
    expect(has('src/lib/supabaseCatalog.js')).toBe(true)
    const migrations = readdirSync(new URL('supabase/migrations/', root))
      .filter((name) => name.endsWith('.sql'))
    expect(migrations.length).toBeGreaterThan(30)
    const allSql = migrations
      .map((name) => read(`supabase/migrations/${name}`))
      .join('\n')
    expect(allSql).toContain('enable row level security')
  })

  it('Edge Functions: all four present, tested, and in CI', () => {
    const ci = read('.github/workflows/ci.yml')
    for (const fn of [
      'redis-cache',
      'get-audio-url',
      'delete-account',
      'publish-scheduled',
    ]) {
      expect(has(`supabase/functions/${fn}/index.ts`), fn).toBe(true)
      expect(has(`supabase/functions/${fn}/index.test.ts`), fn).toBe(true)
      expect(ci, `${fn} tests must run in CI`).toContain(
        `supabase/functions/${fn}/index.test.ts`,
      )
    }
  })

  it('Storage: audio, covers and previews buckets stay wired', () => {
    const uploads = read('src/lib/admin/adminUploads.js')
    expect(uploads).toContain("storage.from('audio')")
    expect(uploads).toContain("bucket: 'covers'")
    expect(uploads).toContain("bucket: 'previews'")
    expect(read('src/lib/coverUrl.js')).toContain('cover')
  })

  it('Auth: provider, sign-in, admin gate, auth-settings check', () => {
    const provider = read('src/lib/AuthProvider.jsx')
    expect(provider).toContain('onAuthStateChange')
    expect(provider).toContain('signInWithPassword')
    expect(read('src/lib/adminGate.js')).toContain('getAdminRedirect')
    expect(has('scripts/check-auth-settings.mjs')).toBe(true)
  })

  it('Playback: signed audio via get-audio-url, guest gate, live check', () => {
    expect(read('src/lib/signedAudio.js')).toContain(
      '/functions/v1/get-audio-url',
    )
    expect(has('src/lib/guestGate.js')).toBe(true)
    expect(has('scripts/live-playback-check.mjs')).toBe(true)
    const deploy = read('.github/workflows/deploy.yml')
    expect(deploy).toContain('live-playback-check.mjs')
    expect(deploy).toContain('smoke-test.mjs')
  })

  it('Monitor heartbeat and architecture lint stay in the pipeline', () => {
    const monitor = read('.github/workflows/monitor.yml')
    expect(monitor).toContain("cron: '*/15 * * * *'")
    expect(read('scripts/pre-deploy-check.sh')).toContain(
      'check-architecture.mjs',
    )
    expect(read('.github/workflows/ci.yml')).toContain(
      'pre-deploy-check.sh',
    )
  })
})

// forced-failure proof run

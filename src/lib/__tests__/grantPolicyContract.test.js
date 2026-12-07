// Permanent-gate grant/policy contract (5 Dec 2026).
//
// The signed-in playback outage happened because code accessed a
// table whose GRANT existed nowhere in migrations. This test parses
// every migration's GRANT/REVOKE statements in order and asserts the
// full Edge Function + client access matrix, so the next table/RPC/
// storage access cannot ship grant-less again. It also scans src/ and
// supabase/functions/ for .from()/.rpc()/storage accesses and fails
// if code touches a table/RPC/bucket the matrix does not cover —
// adding an access requires adding its contract row here.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = new URL('../../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

function listFiles(dir, suffixes) {
  const out = []
  for (const name of readdirSync(new URL(dir, root))) {
    const path = `${dir}${name}`
    if (statSync(new URL(path, root)).isDirectory()) {
      out.push(...listFiles(`${path}/`, suffixes))
    } else if (suffixes.some((suffix) => name.endsWith(suffix))) {
      out.push(path)
    }
  }
  return out
}

const migrationSql = listFiles('supabase/migrations/', ['.sql'])
  .sort()
  .map((path) => read(path))
  .join('\n')
  .replace(/--[^\n]*/g, ' ')
  .toLowerCase()
  .replace(/\s+/g, ' ')

// role|table|privilege and role|function|execute sets, built by
// replaying GRANT/REVOKE statements in migration order.
const tablePrivileges = new Set()
const functionPrivileges = new Set()

for (const statement of migrationSql.split(';')) {
  const grant = statement.match(
    /\b(grant|revoke)\s+([\s\S]+?)\s+on\s+(table\s+|function\s+)?([\s\S]+?)\s+(to|from)\s+([\s\S]+)$/,
  )
  if (!grant) continue
  const [, verb, privilegeText, kindText, objectText, , roleText] = grant
  const privileges = privilegeText.split(',').map((value) => value.trim())
  const roles = roleText.split(',').map((value) => value.trim())
  const objects = objectText.split(',').map((value) => value.trim())
  const isFunction = (kindText || '').includes('function')
  for (const role of roles) {
    for (const object of objects) {
      for (const privilege of privileges) {
        if (privilege === 'all' || privilege.startsWith('all ')) continue
        const key = `${role}|${object}|${privilege}`
        const set = isFunction ? functionPrivileges : tablePrivileges
        if (verb === 'grant') set.add(key)
        else set.delete(key)
      }
    }
  }
}

const hasTable = (role, table, privilege) =>
  tablePrivileges.has(`${role}|public.${table}|${privilege}`)
const hasFunction = (role, fn) =>
  [...functionPrivileges].some(
    (key) => key.startsWith(`${role}|public.${fn}(`) && key.endsWith('|execute'),
  )

// [role, table, privileges] — every row is an access that exists in
// Edge Function or client code today.
const TABLE_MATRIX = [
  // Edge Functions (service_role bypasses RLS, not table privileges)
  ['service_role', 'profiles', ['select']],
  ['service_role', 'user_roles', ['select']],
  ['service_role', 'tracks', ['select', 'update']],
  ['service_role', 'audio_mint_log', ['insert']],
  ['service_role', 'security_events', ['insert']],
  ['service_role', 'admin_audit_log', ['insert']],
  ['service_role', 'liked_tracks', ['delete']],
  ['service_role', 'followed_artists', ['delete']],
  ['service_role', 'playlists', ['delete']],
  // Guest catalog + slug redirects
  ['anon', 'tracks', ['select']],
  ['anon', 'albums', ['select']],
  ['anon', 'artists', ['select']],
  ['anon', 'lyrics', ['select']],
  ['anon', 'playlists', ['select']],
  ['anon', 'playlist_tracks', ['select']],
  ['anon', 'slug_redirects', ['select']],
  // Signed-in client (RLS policies remain the row-level gate)
  ['authenticated', 'tracks', ['select', 'insert', 'update', 'delete']],
  ['authenticated', 'albums', ['select', 'insert', 'update', 'delete']],
  ['authenticated', 'artists', ['select', 'insert', 'update', 'delete']],
  ['authenticated', 'lyrics', ['select', 'insert', 'update', 'delete']],
  ['authenticated', 'playlists', ['select', 'insert', 'update', 'delete']],
  ['authenticated', 'playlist_tracks', ['select', 'insert', 'update', 'delete']],
  ['authenticated', 'profiles', ['select', 'insert', 'update', 'delete']],
  ['authenticated', 'play_events', ['select', 'update', 'delete']], // 023: insert only via record_play()
  ['authenticated', 'liked_tracks', ['select', 'insert', 'update', 'delete']],
  ['authenticated', 'followed_artists', ['select', 'insert', 'update', 'delete']],
  ['authenticated', 'recent_searches', ['select', 'insert', 'update', 'delete']],
  ['authenticated', 'slug_redirects', ['select']],
  ['authenticated', 'track_preview_tokens', ['select', 'insert', 'update', 'delete']],
  ['authenticated', 'admin_audit_log', ['select']],
  ['authenticated', 'security_events', ['select']],
]

const FUNCTION_MATRIX = [
  ['service_role', 'check_audio_mint_rate'],
  ['anon', 'is_blocked'],
  ['anon', 'validate_preview_token'],
  ['anon', 'search_tracks'],
  ['anon', 'search_suggestions'],
  ['authenticated', 'is_admin'],
  ['authenticated', 'is_artist'],
  ['authenticated', 'is_blocked'],
  ['authenticated', 'admin_list_users'],
  ['authenticated', 'admin_set_user'],
  ['authenticated', 'log_admin_action'],
  ['authenticated', 'validate_preview_token'],
  ['authenticated', 'search_tracks'],
  ['authenticated', 'search_suggestions'],
  ['authenticated', 'record_plays'], // 023
]

describe('grant/policy contract', () => {
  it('covers every table access in the matrix', () => {
    for (const [role, table, privileges] of TABLE_MATRIX) {
      for (const privilege of privileges) {
        expect(
          hasTable(role, table, privilege),
          `${role} needs ${privilege} on public.${table} (add a migration grant)`,
        ).toBe(true)
      }
    }
  })

  it('covers every RPC execute in the matrix', () => {
    for (const [role, fn] of FUNCTION_MATRIX) {
      expect(hasFunction(role, fn), `${role} needs EXECUTE on public.${fn}`).toBe(true)
    }
  })

  it('keeps privileged RPCs away from anon/authenticated callers', () => {
    for (const fn of ['admin_list_users', 'admin_set_user', 'log_admin_action', 'check_audio_mint_rate']) {
      expect(hasFunction('anon', fn), `anon must not execute ${fn}`).toBe(false)
    }
    expect(hasFunction('authenticated', 'check_audio_mint_rate')).toBe(false)
  })

  it('owner-artist draft SELECT policies exist (audit P1-4)', () => {
    for (const policy of [
      '"tracks: owner artist select"',
      '"albums: owner artist select"',
      '"lyrics: owner artist select"',
    ]) {
      expect(migrationSql, `missing policy ${policy}`).toContain(policy)
    }
  })

  it('never grants anon profiles or user_roles', () => {
    expect(hasTable('anon', 'profiles', 'select')).toBe(false)
    for (const privilege of ['select', 'insert', 'update', 'delete']) {
      expect(hasTable('anon', 'user_roles', privilege)).toBe(false)
    }
  })

  it('code touches no table/RPC/bucket outside the matrix', () => {
    const code = [
      ...listFiles('src/', ['.js', '.jsx']).filter(
        (path) => !path.includes('__tests__'),
      ),
      ...listFiles('supabase/functions/', ['.ts']).filter(
        (path) => !path.endsWith('.test.ts'),
      ),
    ]
      .map((path) => read(path))
      .join('\n')

    const matrixTables = new Set(TABLE_MATRIX.map(([, table]) => table))
    const codeTables = new Set([
      ...[...code.matchAll(/\.from\(['"]([a-z_]+)['"]\)/g)].map((match) => match[1]),
      // Raw PostgREST calls in Edge Functions (redis-cache,
      // publish-scheduled) bypass .from() — scan those too.
      ...[...code.matchAll(/\/rest\/v1\/([a-z_]+)/g)].map((match) => match[1]),
    ])
    // Storage buckets also appear as .from('audio') etc.
    const buckets = new Set(['audio', 'covers', 'previews'])
    for (const table of codeTables) {
      if (buckets.has(table)) continue
      expect(matrixTables.has(table), `code accesses public.${table} with no contract row`).toBe(true)
    }

    const matrixFunctions = new Set(FUNCTION_MATRIX.map(([, fn]) => fn))
    const codeFunctions = new Set(
      [...code.matchAll(/\.rpc\(['"]([a-z_]+)['"]/g)].map((match) => match[1]),
    )
    for (const fn of codeFunctions) {
      expect(matrixFunctions.has(fn), `code calls rpc ${fn} with no contract row`).toBe(true)
    }
  })

  it('storage buckets keep their RLS policies', () => {
    for (const policy of [
      '"audio: admin select"',
      '"audio: admin insert"',
      '"covers: public read"',
      '"covers: admin insert"',
      '"previews: public read"',
      '"previews: admin insert"',
    ]) {
      expect(migrationSql, `missing storage policy ${policy}`).toContain(policy)
    }
  })

  it('023 play counting keeps blocked/future guards and a real-user SQL test', () => {
    const migration023 = read(
      'supabase/migrations/023_p0_catalog_hygiene_and_server_plays.sql',
    )
    const sqlTest023 = read(
      'supabase/tests/023_p0_catalog_hygiene_and_server_plays.test.sql',
    )
    expect(migration023).toContain('public.is_blocked()')
    expect(migration023).toContain("release_date <= (now() at time zone 'utc')::date")
    expect(migration023).toContain('scheduled_at <= now()')
    expect(migration023).toContain('pg_advisory_xact_lock')
    // play_events.user_id references auth.users(id): the SQL test caller
    // must be selected from auth.users, never a random UUID.
    expect(sqlTest023).toContain('from auth.users u')
    expect(sqlTest023).not.toContain('v_u uuid := gen_random_uuid()')
  })

  it('every public table in the matrix has RLS enabled in migrations', () => {
    const tables = new Set(TABLE_MATRIX.map(([, table]) => table))
    for (const table of tables) {
      expect(
        migrationSql.includes(`alter table public.${table} enable row level security`) ||
          migrationSql.includes(`alter table ${table} enable row level security`),
        `public.${table} must enable row level security`,
      ).toBe(true)
    }
  })
})

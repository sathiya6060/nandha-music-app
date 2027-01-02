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
  // Column-level grants (026/029: `select (id, slug, ...)`) become one
  // `select:<column>` privilege per column.
  const privileges = privilegeText
    .replace(/(\w+)\s*\(([^)]*)\)/g, (_, privilege, columns) =>
      columns
        .split(',')
        .map((column) => `${privilege}:${column.trim()}`)
        .join(','),
    )
    .split(',')
    .map((value) => value.trim())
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
        else {
          set.delete(key)
          // Postgres: revoking a table privilege also revokes it on
          // every column.
          if (!privilege.includes(':')) {
            for (const existing of [...set]) {
              if (existing.startsWith(`${key}:`)) set.delete(existing)
            }
          }
        }
      }
    }
  }
}

// A table privilege, or the same privilege on at least one column
// (column-level SELECT on tracks for anon/authenticated, 026/029).
const hasTable = (role, table, privilege) =>
  tablePrivileges.has(`${role}|public.${table}|${privilege}`) ||
  [...tablePrivileges].some((key) => key.startsWith(`${role}|public.${table}|${privilege}:`))
const hasTableWide = (role, table, privilege) =>
  tablePrivileges.has(`${role}|public.${table}|${privilege}`)
const hasColumn = (role, table, privilege, column) =>
  hasTableWide(role, table, privilege) ||
  tablePrivileges.has(`${role}|public.${table}|${privilege}:${column}`)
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
  ['service_role', 'audio_keys', ['select', 'insert', 'update']],
  ['service_role', 'security_events', ['insert']],
  ['service_role', 'admin_audit_log', ['insert']],
  ['service_role', 'liked_tracks', ['delete']],
  ['service_role', 'followed_artists', ['delete']],
  ['service_role', 'playlists', ['delete']],
  // Former redis-cache non-admin SET verification (028, review #3);
  // SET is admin-only since 2 Jan 2027, grants retained (harmless,
  // other catalog reads use them) — revoke only with a migration.
  ['service_role', 'artists', ['select']],
  ['service_role', 'albums', ['select']],
  ['service_role', 'lyrics', ['select']],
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
  // 031: admin Analytics reads the no-result log (admin-only RLS policy)
  ['authenticated', 'search_misses', ['select']],
  // 034: global site settings + Song of the Day — public read, admin
  // write (RLS: is_admin() and not is_blocked())
  ['anon', 'site_settings', ['select']],
  ['authenticated', 'site_settings', ['select', 'insert', 'update', 'delete']],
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
  ['authenticated', 'track_review_info'], // 028 (review #6)
  ['authenticated', 'tracks_review_info'], // 029 (review #6)
  ['anon', 'record_search_miss'], // 031: guests' no-result searches
  ['authenticated', 'record_search_miss'], // 031
  ['authenticated', 'my_artist_profiles'], // 040: own artist profiles, owner_id hidden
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
    expect(hasFunction('anon', 'track_review_info'), 'anon must not execute track_review_info').toBe(false)
    expect(hasFunction('anon', 'tracks_review_info'), 'anon must not execute tracks_review_info').toBe(false)
    expect(hasFunction('anon', 'my_artist_profiles'), 'anon must not execute my_artist_profiles').toBe(false)
  })

  it('026/029: tracks review columns are hidden from anon AND authenticated (review #6)', () => {
    const reviewColumns = ['review_note', 'submitted_by', 'reviewed_by', 'reviewed_at']
    const publicColumns = [
      'id', 'slug', 'title_en', 'title_ta', 'artist_id', 'album_id', 'composer', 'lyricist',
      'genre', 'language', 'duration_sec', 'audio_128_url', 'audio_320_url', 'cover_url',
      'status', 'plays', 'release_date', 'hook_start_sec', 'hook_duration_sec',
      'description', 'story', 'scheduled_at', 'review_status', 'created_at', 'updated_at',
    ]
    for (const role of ['anon', 'authenticated']) {
      expect(hasTableWide(role, 'tracks', 'select'), `${role} must not have table SELECT on tracks`).toBe(false)
      for (const column of reviewColumns) {
        expect(hasColumn(role, 'tracks', 'select', column), `${role} must not SELECT tracks.${column}`).toBe(false)
      }
      for (const column of publicColumns) {
        expect(hasColumn(role, 'tracks', 'select', column), `${role} needs SELECT on tracks.${column}`).toBe(true)
      }
    }
    // Writes stay table-wide for signed-in users (admins, artist submit).
    for (const privilege of ['insert', 'update', 'delete']) {
      expect(hasTableWide('authenticated', 'tracks', privilege)).toBe(true)
    }
    const migration029 = read('supabase/migrations/029_revoke_review_columns_authenticated.sql')
      .replace(/--[^\n]*/g, ' ')
      .toLowerCase()
      .replace(/\s+/g, ' ')
    expect(migration029).toContain('create or replace function public.tracks_review_info(p_tracks uuid[])')
    expect(migration029).toContain('security definer')
    expect(migration029).toContain('set search_path = public')
    expect(migration029).toContain('not public.is_blocked()')
  })

  it('028: slug redirects are never re-pointed by a rename (review #8)', () => {
    const migration028 = read('supabase/migrations/028_review_columns_authenticated.sql')
      .replace(/--[^\n]*/g, ' ')
      .toLowerCase()
      .replace(/\s+/g, ' ')
    expect(migration028).toContain('create or replace function public.tracks_slug_redirect()')
    expect(migration028).toContain('on conflict (old_slug) do nothing')
    expect(migration028).not.toContain('do update set track_id')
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

  it('031: search_misses is write-only via the definer RPC and admin-read only', () => {
    for (const privilege of ['select', 'insert', 'update', 'delete']) {
      expect(hasTable('anon', 'search_misses', privilege), `anon must not ${privilege} search_misses`).toBe(false)
    }
    for (const privilege of ['insert', 'update', 'delete']) {
      expect(
        hasTable('authenticated', 'search_misses', privilege),
        `authenticated must not ${privilege} search_misses directly`,
      ).toBe(false)
    }
    const migration031 = read('supabase/migrations/031_search_misses.sql')
      .replace(/--[^\n]*/g, ' ')
      .toLowerCase()
      .replace(/\s+/g, ' ')
    expect(migration031).toContain('revoke all on table public.search_misses from anon, authenticated')
    expect(migration031).toContain('create or replace function public.record_search_miss(p_query text)')
    expect(migration031).toContain('security definer')
    expect(migration031).toContain('set search_path = public')
    expect(migration031).toContain("interval '60 seconds'")
    expect(migration031).toContain('char_length(v_query) > 100')
    // Exactly one policy, admin SELECT; no client insert policy.
    expect(migration031).toContain('"search_misses: admin read" on public.search_misses for select using (public.is_admin())')
    expect(migration031.match(/create policy/g)).toHaveLength(1)
    expect(migration031).not.toContain('user_id')
  })

  it('034: site_settings is public-read, admin-write only', () => {
    for (const privilege of ['insert', 'update', 'delete']) {
      expect(hasTable('anon', 'site_settings', privilege), `anon must not ${privilege} site_settings`).toBe(false)
    }
    const migration034 = read('supabase/migrations/034_site_settings.sql')
      .replace(/--[^\n]*/g, ' ')
      .toLowerCase()
      .replace(/\s+/g, ' ')
    expect(migration034).toContain('revoke all on table public.site_settings from anon, authenticated')
    expect(migration034).toContain("check (key in ('site', 'song_of_day'))")
    expect(migration034).toContain('pg_column_size(value) < 32768')
    expect(migration034).toContain(
      '"site_settings: public read" on public.site_settings for select to anon, authenticated using (true)',
    )
    expect(migration034).toContain(
      '"site_settings: admin write" on public.site_settings for all to authenticated using (public.is_admin() and not public.is_blocked()) with check (public.is_admin() and not public.is_blocked())',
    )
    expect(migration034.match(/create policy/g)).toHaveLength(2)
    // Author + audit are server-side: updated_by from auth.uid(), every
    // change logged through log_admin_action with an ALLOWED action.
    expect(migration034).toContain('new.updated_by := auth.uid()')
    expect(migration034).toContain("perform public.log_admin_action('artist.update', 'artist', _key, _details)")
    expect(migration034).toContain("'event', 'site_settings'")
    const sqlTest034 = read('supabase/tests/034_site_settings.test.sql')
    expect(sqlTest034).toContain('from auth.users u')
    expect(sqlTest034).toContain('rollback;')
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

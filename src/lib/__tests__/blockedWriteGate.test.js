// Blocked-user write gate — static regression contract.
//
// profiles.blocked must stop a signed-in user from writing through
// the API, not just hide the app in the browser. There is no local
// Postgres on this machine, so this test replays every migration in
// filename order and checks the FINAL state it produces:
//
//   1. public.is_blocked() exists (SECURITY DEFINER, reads the
//      caller's own profiles.blocked) and both anon and
//      authenticated may execute it — anon needs EXECUTE because
//      FOR ALL admin policies are also evaluated for anon reads
//      (migration 019), authenticated needs it for write policies.
//   2. Every final write policy (INSERT / UPDATE / DELETE / ALL,
//      public tables and storage.objects) carries
//      `not public.is_blocked()`. A later migration that recreates
//      a write policy without the guard fails here.
//   3. The user-library tables (liked_tracks, followed_artists,
//      playlists, playlist_tracks, recent_searches) each still
//      have write policies, all guarded.
//   4. play_events has no direct client write policy at all and
//      INSERT is revoked from anon/authenticated (migration 023):
//      plays only enter through record_play().
//   5. Every SECURITY DEFINER RPC that writes and is callable by
//      a signed-in user checks is_blocked() in its final
//      definition, because SECURITY DEFINER bypasses RLS:
//      admin_set_user, log_admin_action, record_play,
//      record_search_miss. record_plays delegates to record_play.
//
// Live proof (blocked JWT against PostgREST) stays a dashboard
// step after the migration is applied; this file pins the shape
// so the gate cannot silently regress in a later migration.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'

const MIGRATIONS_DIR = new URL('../../../supabase/migrations/', import.meta.url)
const files = readdirSync(MIGRATIONS_DIR)
  .filter((name) => name.endsWith('.sql'))
  .sort()

const sources = files.map((name) => ({
  name,
  sql: readFileSync(new URL(name, MIGRATIONS_DIR), 'utf8')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n'),
}))
const ALL_SQL = sources.map((source) => source.sql).join('\n')

// Replay drop/create policy statements in migration order.
function finalPolicies() {
  const policies = new Map()
  const pattern =
    /(drop policy if exists|create policy)\s+"([^"]+)"\s+on\s+([\w.]+)([^;]*);/gi
  for (const { name, sql } of sources) {
    for (const match of sql.matchAll(pattern)) {
      const [, kind, policy, table, rest] = match
      const key = `${table.toLowerCase()} ${policy}`
      if (kind.toLowerCase().startsWith('drop')) {
        policies.delete(key)
      } else {
        const command = /\bfor\s+(all|select|insert|update|delete)\b/i.exec(rest)
        policies.set(key, {
          file: name,
          table: table.toLowerCase(),
          policy,
          command: command ? command[1].toLowerCase() : 'all',
          guarded: rest.includes('not public.is_blocked()'),
        })
      }
    }
  }
  return [...policies.values()]
}

// Last CREATE OR REPLACE definition of each function wins.
function finalFunction(name) {
  const pattern = new RegExp(
    `create or replace function public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`,
    'gi',
  )
  const matches = [...ALL_SQL.matchAll(pattern)]
  return matches.length ? matches[matches.length - 1][0] : ''
}

const policies = finalPolicies()
const writePolicies = policies.filter((policy) => policy.command !== 'select')

describe('blocked-user write gate — helper', () => {
  it('is_blocked() reads the caller profile blocked flag, SECURITY DEFINER', () => {
    const helper = finalFunction('is_blocked')
    expect(helper).toContain('security definer')
    expect(helper).toContain('from public.profiles')
    expect(helper).toContain('id = auth.uid() and blocked = true')
  })

  it('anon and authenticated may execute is_blocked()', () => {
    expect(ALL_SQL).toContain(
      'grant execute on function public.is_blocked() to authenticated',
    )
    expect(ALL_SQL).toContain(
      'grant execute on function public.is_blocked() to anon',
    )
  })
})

describe('blocked-user write gate — RLS write policies', () => {
  it('every final write policy denies blocked users', () => {
    const unguarded = writePolicies
      .filter((policy) => !policy.guarded)
      .map((policy) => `${policy.table} "${policy.policy}" (${policy.file})`)
    expect(unguarded).toEqual([])
    // 43 write policies at migration 041; the floor stops a
    // migration silently dropping coverage instead of guarding it.
    expect(writePolicies.length).toBeGreaterThanOrEqual(43)
  })

  it('user-library tables keep guarded write policies', () => {
    for (const table of [
      'public.liked_tracks',
      'public.followed_artists',
      'public.playlists',
      'public.playlist_tracks',
      'public.recent_searches',
    ]) {
      const tableWrites = writePolicies.filter((policy) => policy.table === table)
      expect(tableWrites.length, table).toBeGreaterThan(0)
      expect(tableWrites.every((policy) => policy.guarded), table).toBe(true)
    }
  })

  it('play_events has no direct client write path', () => {
    const direct = writePolicies.filter(
      (policy) => policy.table === 'public.play_events',
    )
    expect(direct).toEqual([])
    expect(ALL_SQL).toContain(
      'revoke insert on public.play_events from authenticated, anon',
    )
  })
})

describe('blocked-user write gate — SECURITY DEFINER write RPCs', () => {
  it.each(['admin_set_user', 'log_admin_action', 'record_play', 'record_search_miss'])(
    '%s checks is_blocked() in its final definition',
    (name) => {
      expect(finalFunction(name)).toContain('public.is_blocked()')
    },
  )

  it('record_plays only writes through the guarded record_play()', () => {
    expect(finalFunction('record_plays')).toContain('public.record_play(')
  })
})

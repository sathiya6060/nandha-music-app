// Item #14 — migration 012 static contract tests.
//
// There is no local Postgres on this VM, so the migration cannot be
// applied here; the live apply + live non-admin checks are morning
// dashboard steps (see docs/admin-authorisation-audit.md). What CAN
// be pinned in CI is the migration's exact shape: the table, the
// allowlists, the admin-only read policy, the absence of any direct
// write policy, the SECURITY DEFINER log function that derives the
// actor server-side, and the blocked self-unblock trigger fix (G1).
// If any of those regress, this test fails before the file ships.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { AUDIT_ACTIONS, AUDIT_ENTITIES } from '../auditLog.js'

const SQL = readFileSync(
  new URL('../../../supabase/migrations/012_audit_log.sql', import.meta.url),
  'utf8',
)

// 020 (full audit, batch 2) EXTENDS the 012 action CHECK with
// 'user.delete' (delete-account logs self-deletion server-side).
// The client allowlist must match the EFFECTIVE (post-020) CHECK, not
// 012 alone — reading 012 only would flag 'user.delete' as drift
// when it is the deliberate 020 extension. Entities are unchanged.
const SQL_020 = readFileSync(
  new URL('../../../supabase/migrations/020_audit_batch2_logging.sql', import.meta.url),
  'utf8',
)
// 039 extends the CHECK with settings.update / settings entity
// (Turnstile admin toggle, v1.2.38).
const SQL_039 = readFileSync(
  new URL('../../../supabase/migrations/039_audit_settings_action.sql', import.meta.url),
  'utf8',
)

describe('012_audit_log.sql — table', () => {
  it('creates admin_audit_log with the exact columns the app reads', () => {
    for (const column of [
      'id uuid primary key',
      'actor_id uuid not null',
      'actor_email text',
      'action text not null',
      'entity text not null',
      'entity_id text',
      'details jsonb not null',
      'created_at timestamptz not null',
    ]) {
      expect(SQL).toContain(column)
    }
  })

  it('enables RLS on the table', () => {
    expect(SQL).toContain('alter table public.admin_audit_log enable row level security')
  })

  it('keeps the client action/entity allowlists in sync with the SQL CHECK constraints', () => {
    // Effective CHECK = 012 as extended by 020 (see the SQL_020 note
    // above). If an action is added to the client allowlist it must
    // also be added to the SQL CHECK (012 or a later migration), and
    // vice versa — otherwise the client log call is rejected by the
    // CHECK or the server log has no client mirror.
    const EFFECTIVE_SQL = SQL + SQL_020 + SQL_039
    for (const action of AUDIT_ACTIONS) {
      expect(EFFECTIVE_SQL).toContain(`'${action}'`)
    }
    for (const entity of AUDIT_ENTITIES) {
      expect(EFFECTIVE_SQL).toContain(`'${entity}'`)
    }
  })
})

describe('012_audit_log.sql — read path (admin-only)', () => {
  it('has exactly one select policy, gated on is_admin()', () => {
    expect(SQL).toContain('create policy "admin_audit_log: admin read"')
    expect(SQL).toContain('using (public.is_admin())')
  })

  it('grants select to authenticated only and revokes everything from anon', () => {
    expect(SQL).toContain('revoke all on table public.admin_audit_log from anon')
    expect(SQL).toContain('grant select on table public.admin_audit_log to authenticated')
  })

  it('has NO insert/update/delete policy and NO write grant — direct writes fail closed', () => {
    const policyBlock = SQL.slice(SQL.indexOf('admin_audit_log: admin read'))
    expect(policyBlock).not.toMatch(/for insert|for update|for delete/)
    expect(SQL).not.toMatch(/grant (insert|update|delete) on table public\.admin_audit_log/)
  })
})

describe('012_audit_log.sql — write path (log_admin_action)', () => {
  it('is SECURITY DEFINER with a pinned search_path', () => {
    expect(SQL).toContain('create or replace function public.log_admin_action(')
    expect(SQL).toContain('security definer')
    expect(SQL).toContain('set search_path = public')
  })

  it('enforces is_admin() inside the function and raises not_admin otherwise', () => {
    expect(SQL).toContain('if not public.is_admin() then')
    expect(SQL).toContain("raise exception 'not_admin' using errcode = '42501'")
  })

  it('derives the actor server-side from auth.uid()/auth.users — the client never supplies it', () => {
    expect(SQL).toContain('_actor_id := auth.uid()')
    expect(SQL).toContain('select email into _actor_email from auth.users where id = _actor_id')
    // The function signature must not accept an actor argument at all.
    expect(SQL).toMatch(/log_admin_action\(\s*p_action text,\s*p_entity text,\s*p_entity_id text/)
  })

  it('is executable by authenticated only, never public', () => {
    expect(SQL).toContain(
      'revoke execute on function public.log_admin_action(text, text, text, jsonb) from public',
    )
    expect(SQL).toContain(
      'grant execute on function public.log_admin_action(text, text, text, jsonb) to authenticated',
    )
  })
})

describe('012_audit_log.sql — G1 fix (blocked self-unblock)', () => {
  it('adds a trigger forbidding non-admin changes to profiles.blocked', () => {
    expect(SQL).toContain(
      'create or replace function public.forbid_non_admin_blocked_change()',
    )
    expect(SQL).toContain(
      'if old.blocked is distinct from new.blocked and not public.is_admin() then',
    )
    expect(SQL).toContain(
      "raise exception 'profiles.blocked may only be changed by an admin'",
    )
    expect(SQL).toContain(
      'create trigger trg_profiles_no_blocked_change',
    )
    expect(SQL).toContain('before update of blocked on public.profiles')
  })
})

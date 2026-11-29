-- ============================================================================
-- Nandha Music — 012_audit_log.sql (backlog item #14, 29 Nov 2026)
--
-- WHAT IT ADDS
--   1. public.admin_audit_log — an append-only log of admin actions
--      (who, what, when). Readable by admins only; written ONLY through
--      the SECURITY DEFINER function public.log_admin_action() below.
--   2. public.log_admin_action() — the single server-side write path.
--      It enforces public.is_admin() itself and derives the actor from
--      the caller's JWT (auth.uid() + auth.users) — the client NEVER
--      supplies the actor, so a log entry cannot be forged under
--      another admin's name. Action/entity are allowlisted by CHECK
--      constraints on the table, so the log cannot be spammed with
--      arbitrary actions.
--   3. A trigger closing GAP G1 (found by the item #14 audit): the
--      005 owner-update policy on profiles lets a signed-in user
--      update ANY column except `role` (guarded by
--      trg_profiles_no_role_change). A BLOCKED user could therefore
--      set profiles.blocked = false on their own row and defeat the
--      block, then sign in normally. The new trigger below forbids
--      non-admin changes to `blocked` the same way 005 forbids
--      non-admin changes to `role`. The only legitimate writer of
--      `blocked` is admin_set_user() (007, SECURITY DEFINER, admin
--      only) — it still works, because auth.uid() inside the trigger
--      is still the admin caller's JWT, so is_admin() is true there.
--
-- WHY A FUNCTION, NOT A DIRECT INSERT POLICY (pattern choice):
-- the codebase already uses SECURITY DEFINER RPCs as the server-side
-- write path for admin-only data (007 admin_list_users /
-- admin_set_user). A direct "admin insert" RLS policy would also
-- work, but it would let the client choose actor_id/actor_email —
-- the function derives both server-side, which is the whole point
-- of an audit log. There is deliberately NO insert policy on the
-- table at all: direct inserts from any key fail closed.
--
-- APPLY: Supabase dashboard -> SQL Editor -> paste -> Run. (A parent
-- browser task applies migrations; this file is NOT applied by the
-- agent that wrote it, and no SQL was run against the live database.)
-- IDEMPOTENT: create table if not exists, drop + recreate policies /
-- triggers / functions with CREATE OR REPLACE. Safe to re-run.
-- Depends on: 001 (is_admin()), 005 (profiles policies/triggers),
-- 007 (admin_set_user writes profiles.blocked).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. The table. Append-only: no UPDATE / DELETE policy exists, and no
--    UPDATE / DELETE grant is given, so entries can never be edited or
--    erased through the API — not even by an admin.
-- ---------------------------------------------------------------------------
create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null,
  actor_email text,
  action text not null check (action in (
    'track.create', 'track.update', 'track.delete', 'track.publish',
    'album.create', 'album.update', 'album.delete',
    'artist.create', 'artist.update', 'artist.delete',
    'playlist.create', 'playlist.update', 'playlist.delete',
    'lyrics.update',
    'user.role_change', 'user.block_change'
  )),
  entity text not null check (entity in (
    'track', 'album', 'artist', 'playlist', 'lyrics', 'user'
  )),
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.admin_audit_log enable row level security;

-- Admins may READ the log (the /admin/audit-log view). Nobody may
-- read it otherwise — there is no public/anon SELECT grant.
drop policy if exists "admin_audit_log: admin read" on public.admin_audit_log;

create policy "admin_audit_log: admin read"
  on public.admin_audit_log for select
  using (public.is_admin());

-- No INSERT / UPDATE / DELETE policy on purpose: writes go only
-- through log_admin_action() below (SECURITY DEFINER, bypasses RLS).
-- A direct insert/update/delete from any key fails closed.

-- GRANTs (H1 pattern from 001/008): the admin client reads this table
-- as `authenticated`; without the grant the policy never gets a
-- chance to allow the read. No write grants — the function owns writes.
revoke all on table public.admin_audit_log from anon;
grant select on table public.admin_audit_log to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The write path. SECURITY DEFINER so it bypasses RLS (there is no
--    insert policy); is_admin() is checked inside, so a leaked grant
--    cannot escalate a listener — same shape as 007 admin_set_user().
--    The actor is derived server-side from the JWT; the client passes
--    only action / entity / entity_id / details.
-- ---------------------------------------------------------------------------
create or replace function public.log_admin_action(
  p_action text,
  p_entity text,
  p_entity_id text default null,
  p_details jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _actor_id uuid;
  _actor_email text;
  _id uuid;
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  _actor_id := auth.uid();
  if _actor_id is null then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  select email into _actor_email from auth.users where id = _actor_id;
  insert into public.admin_audit_log
    (actor_id, actor_email, action, entity, entity_id, details)
  values (_actor_id, _actor_email, p_action, p_entity, p_entity_id, coalesce(p_details, '{}'::jsonb))
  returning id into _id;
  return _id;
end;
$$;

revoke execute on function public.log_admin_action(text, text, text, jsonb) from public;
grant execute on function public.log_admin_action(text, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. GAP G1 fix — a blocked user must not be able to unblock
--    themselves. Mirrors 005's forbid_non_admin_role_change, for the
--    `blocked` column. Admin writes still pass: admin_set_user() runs
--    as SECURITY DEFINER but auth.uid() is still the admin caller's
--    JWT, so is_admin() is true inside this trigger when it fires
--    from that function.
-- ---------------------------------------------------------------------------
create or replace function public.forbid_non_admin_blocked_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.blocked is distinct from new.blocked and not public.is_admin() then
    raise exception 'profiles.blocked may only be changed by an admin';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_no_blocked_change on public.profiles;

create trigger trg_profiles_no_blocked_change
before update of blocked on public.profiles
for each row execute function public.forbid_non_admin_blocked_change();

-- Verify (expect: table + 1 select policy, no insert/update/delete
-- policies; function + trigger listed):
--   select tablename, policyname, cmd from pg_policies
--     where schemaname = 'public' and tablename = 'admin_audit_log';
--   select proname from pg_proc
--     where proname in ('log_admin_action', 'forbid_non_admin_blocked_change');
--   select trigger_name from information_schema.triggers
--     where event_object_table = 'profiles'
--       and trigger_name = 'trg_profiles_no_blocked_change';
--   -- As a NON-admin JWT: select from admin_audit_log -> 0 rows;
--   -- select log_admin_action('track.update','track') -> 42501.
--   -- As the admin JWT: log_admin_action(...) -> uuid, and the row
--   -- appears in /admin/audit-log.
--   -- As a BLOCKED user (direct PostgREST): update profiles set
--   -- blocked=false where id=auth.uid() -> error, row unchanged.

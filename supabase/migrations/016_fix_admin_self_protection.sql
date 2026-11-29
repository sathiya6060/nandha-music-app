-- ============================================================================
-- Nandha Music — 016_fix_admin_self_protection.sql (zip-3 Task 2, P0, 30 Nov 2026)
--
-- WHAT WAS ALREADY FIXED (verified in code — do NOT duplicate):
--   * role:    005 trg_profiles_no_role_change
--              (BEFORE UPDATE OF role on profiles) stops a non-admin
--              changing their own role.
--   * blocked: 012 trg_profiles_no_blocked_change
--              (BEFORE UPDATE OF blocked on profiles) stops a
--              non-admin (including a blocked user) unblocking
--              themselves.
--   Both triggers are the mechanism: a WITH CHECK alone cannot
--   compare the new column value to the old one. Live application
--   of 012 was recorded 29 Nov 19:01 IST but was NOT re-verified
--   in this task — the test file asserts both triggers exist live
--   before testing the new check, so a missing 012 fails loudly
--   instead of passing silently.
--
-- WHAT THIS ADDS (the only open half of Task 2):
--   admin_set_user() (007) had no self-check: an admin could call
--   it with p_user_id = auth.uid() and demote or block THEMSELVES,
--   locking themselves out of /admin with nobody left to undo it.
--   The function now rejects both:
--     * self-demotion: p_user_id = auth.uid() and p_role is a
--       non-admin role ('listener' / 'artist')
--     * self-blocking: p_user_id = auth.uid() and p_blocked = true
--   A no-op self-call (p_role = 'admin', p_blocked = false) still
--   succeeds — the guard is narrow, it only blocks the foot-gun.
--   Demoting or blocking ANOTHER admin is unchanged (product
--   decision, full-audit V5 — out of scope here).
--
-- SCOPE NOTE: an admin's DIRECT PostgREST update to their own
-- profiles row is still allowed (the "admin all" policy; the
-- 005/012 triggers only bind non-admins). The foot-gun this
-- closes is the admin UI path (UsersAdmin → admin_set_user),
-- where one click could lock the only admin out. The UI already
-- surfaces the RPC error (UsersAdmin updateUser shows
-- rpcError.message), so no client change is needed.
--
-- IDEMPOTENT: CREATE OR REPLACE on admin_set_user() only; the
-- signature and return type are unchanged, so existing grants are
-- preserved (re-issued below anyway). search_path stays pinned to
-- public (007's definition). No other migration is edited; no
-- trigger is added — the 005/012 triggers already cover the
-- non-admin halves.
--
-- APPLY: Supabase dashboard → SQL Editor → paste → Run (project
-- nandha-music). Then run
-- supabase/tests/016_fix_admin_self_protection.test.sql in the same
-- editor — it must PASS. On a database with only 001–015 it FAILS
-- at assertion 0 (the self-check is absent) — that IS the pre-fix
-- behaviour.
-- ============================================================================

create or replace function public.admin_set_user(
  p_user_id uuid,
  p_role text default null,
  p_blocked boolean default null
)
returns table (
  id uuid,
  email text,
  created_at timestamptz,
  role text,
  blocked boolean,
  display_name text
)
language plpgsql
security definer
set search_path = public
as $$
-- 016 FIX (30 Nov 02:20 IST, found by the live C3 test): the RETURNS TABLE
-- output column "id" collides with profiles.id in ON CONFLICT (id) —
-- PL/pgSQL raises 42702 ambiguous column. This defect was latent in
-- 007 too (same body): any admin_set_user() call reaching the INSERT
-- failed, so the RPC never worked end-to-end. use_column resolves
-- every ambiguous reference to the table column (the OUT variables
-- are never read by name in this body).
#variable_conflict use_column
declare
  _email text;
  _created_at timestamptz;
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  -- 016: an admin must not be able to demote or block themselves —
  -- there would be nobody left to undo it. Checked here, before
  -- any write, so a rejected call changes nothing. (auth.uid() is
  -- non-null here: the is_admin() check above already rejected
  -- anonymous callers.)
  if p_user_id = auth.uid() then
    if p_role is not null and p_role <> 'admin' then
      raise exception 'cannot_change_own_role: an admin cannot demote their own account';
    end if;
    if p_blocked is true then
      raise exception 'cannot_block_self: an admin cannot block their own account';
    end if;
  end if;
  if p_role is not null and p_role not in ('listener', 'artist', 'admin') then
    raise exception 'invalid_role: %', p_role;
  end if;

  select u.email, u.created_at into _email, _created_at
    from auth.users u where u.id = p_user_id;
  if not found then
    raise exception 'user_not_found: %', p_user_id;
  end if;

  -- Role: user_roles is the authority RLS checks; profiles.role is
  -- kept in sync as the display role.
  if p_role is not null then
    delete from public.user_roles where user_id = p_user_id;
    if p_role <> 'listener' then
      insert into public.user_roles (user_id, role) values (p_user_id, p_role);
    end if;
  end if;

  insert into public.profiles (id, email, role, blocked)
  values (p_user_id, _email, coalesce(p_role, 'listener'), coalesce(p_blocked, false))
  on conflict (id) do update set
    email = excluded.email,
    role = coalesce(p_role, public.profiles.role),
    blocked = coalesce(p_blocked, public.profiles.blocked),
    updated_at = now();

  return query
    select
      u.id::uuid,
      u.email::text,
      u.created_at::timestamptz,
      coalesce(
        (select 'admin' from public.user_roles r
          where r.user_id = u.id and r.role = 'admin' limit 1),
        (select 'artist' from public.user_roles r
          where r.user_id = u.id and r.role = 'artist' limit 1),
        p.role,
        'listener'
      )::text as role,
      coalesce(p.blocked, false)::boolean as blocked,
      p.display_name::text
    from auth.users u
    left join public.profiles p on p.id = u.id
    where u.id = p_user_id;
end;
$$;

-- Grants unchanged from 007 (re-issued so the file is self-contained):
-- authenticated only — never anon, never public.
revoke execute on function public.admin_set_user(uuid, text, boolean) from public;
grant execute on function public.admin_set_user(uuid, text, boolean) to authenticated;

-- Verify (expect: the function body contains both self-check strings;
-- run the test file for the behaviour):
--   select pg_get_functiondef(oid) from pg_proc
--     where proname = 'admin_set_user';
--   select trigger_name from information_schema.triggers
--     where event_object_table = 'profiles'
--       and trigger_name in ('trg_profiles_no_role_change',
--                            'trg_profiles_no_blocked_change');

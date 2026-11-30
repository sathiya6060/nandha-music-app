-- ============================================================================
-- Nandha Music — 020_audit_batch2_logging.test.sql
-- Run AFTER 020_audit_batch2_logging.sql in the Supabase SQL Editor.
-- Conventions (015/016/017/018 tests): one transaction, JWT simulation
-- via set_config('request.jwt.claims', ...) as postgres, real users,
-- real admin. On ANY failure the transaction rolls back (nothing
-- changes). On success the test restores every row it touched, then
-- COMMITs.
--
-- Sections:
--   0 — 020 is applied (security_events exists, 'user.delete' is an
--       allowed audit action, tracks_review_guard has its search_path
--       pin).
--   G — C-M11: admin_set_user() writes server-side audit rows for a
--       role change and a block change, with the ADMIN as actor (the
--       rows must exist even though no client logged anything — that
--       is the whole point: a direct RPC call can no longer bypass
--       the log).
--   H — M2: security_events accepts a rate_limited row, is RLS-gated
--       to admins, and has no client-insert policy (service_role only).
--   I — M2: 'user.delete' is accepted by the admin_audit_log CHECK
--       (the delete-account function logs there).
--   J — V2: tracks_review_guard() carries search_path = public.
--
-- What this CANNOT test (RLS is bypassed as postgres): the live
-- behaviour of the Edge Function inserts (publish-scheduled's
-- track.publish rows, delete-account's user.delete row, the three
-- functions' rate_limited rows) — those are covered by the Deno
-- handler tests (supabase/functions/*/index.test.ts), which stub the
-- PostgREST boundary and assert the inserts are attempted.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 0 — assert 020 is applied.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.security_events') is null then
    raise exception 'ASSERTION 0 FAILED: public.security_events does not exist — run 020 first';
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.admin_audit_log'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%user.delete%'
  ) then
    raise exception 'ASSERTION 0 FAILED: admin_audit_log CHECK does not allow user.delete — run 020 first';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Setup + G + H + I + J + restore — one DO block (018 pattern): the
-- real admin and a real non-admin target are resolved from the live
-- DB, the target's roles/profile are saved and restored at the end.
-- ---------------------------------------------------------------------------
do $$
declare
  _admin uuid;
  _target uuid;
  _target_roles text[];
  _target_profile_role text;
  _target_profile_blocked boolean;
  _jwt jsonb;
  _n int;
  _cfg text[];
  _base_role int;
  _base_block int;
  _base_all int;
begin
  select u.id into _admin
  from auth.users u
  join public.user_roles r on r.user_id = u.id and r.role = 'admin'
  limit 1;
  if _admin is null then
    raise exception 'SETUP FAILED: no admin user found in user_roles';
  end if;
  select u.id into _target
  from auth.users u
  join public.profiles p on p.id = u.id
  where u.id <> _admin
    and not exists (select 1 from public.user_roles r where r.user_id = u.id and r.role = 'admin')
  limit 1;
  if _target is null then
    raise exception 'SETUP FAILED: no non-admin user with a profiles row found';
  end if;

  select array_agg(role order by role) into _target_roles
  from public.user_roles where user_id = _target;
  select role, blocked into _target_profile_role, _target_profile_blocked
  from public.profiles where id = _target;

  -- Simulate the ADMIN's JWT (auth.uid() + role claim) for the RPC calls.
  _jwt := jsonb_build_object('sub', _admin::text, 'role', 'authenticated');
  perform set_config('request.jwt.claims', _jwt::text, true);

  -- 30 Nov 13:56 IST fix (G3 failure): admin_audit_log already held 2
  -- user.role_change rows for this (target, admin) pair from 29 Nov
  -- 21:07 UTC (old client-side logging, Task 2 live test) — counting
  -- ALL rows assumed a clean slate. Count deltas instead, and never
  -- delete pre-existing audit history in the restore step.
  select count(*) into _base_role from public.admin_audit_log
    where action = 'user.role_change' and entity = 'user'
      and entity_id = _target::text and actor_id = _admin
      and details->>'role' = 'artist';
  select count(*) into _base_block from public.admin_audit_log
    where action = 'user.block_change' and entity = 'user'
      and entity_id = _target::text and actor_id = _admin
      and (details->>'blocked')::boolean is true;
  select count(*) into _base_all from public.admin_audit_log
    where entity_id = _target::text and actor_id = _admin;

  -- G — C-M11: admin_set_user() logs server-side. No client call is
  -- made here at all — if the rows exist, the server wrote them.
  perform public.admin_set_user(_target, 'artist', null);
  select count(*) into _n from public.admin_audit_log
    where action = 'user.role_change'
      and entity = 'user'
      and entity_id = _target::text
      and actor_id = _admin
      and details->>'role' = 'artist';
  if _n - _base_role <> 1 then
    raise exception 'ASSERTION G1 FAILED: admin_set_user(role) wrote % new user.role_change audit rows, expected 1 (before %, after %)', _n - _base_role, _base_role, _n;
  end if;

  perform public.admin_set_user(_target, null, true);
  select count(*) into _n from public.admin_audit_log
    where action = 'user.block_change'
      and entity = 'user'
      and entity_id = _target::text
      and actor_id = _admin
      and (details->>'blocked')::boolean is true;
  if _n - _base_block <> 1 then
    raise exception 'ASSERTION G2 FAILED: admin_set_user(blocked) wrote % new user.block_change audit rows, expected 1 (before %, after %)', _n - _base_block, _base_block, _n;
  end if;

  -- A call with neither parameter logs nothing extra.
  perform public.admin_set_user(_target, null, null);
  select count(*) into _n from public.admin_audit_log
    where entity_id = _target::text and actor_id = _admin;
  if _n - _base_all <> 2 then
    raise exception 'ASSERTION G3 FAILED: expected exactly 2 NEW audit rows for the test user, got % (before %, after %)', _n - _base_all, _base_all, _n;
  end if;

  -- H — M2: security_events shape + RLS.
  if not (select relrowsecurity from pg_class where oid = 'public.security_events'::regclass) then
    raise exception 'ASSERTION H1 FAILED: RLS is not enabled on security_events';
  end if;
  if (select count(*) from pg_policies
        where schemaname = 'public' and tablename = 'security_events') <> 1 then
    raise exception 'ASSERTION H2 FAILED: security_events must have exactly 1 policy (admin read)';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'security_events'
      and policyname = 'security_events: admin read'
      and cmd = 'SELECT'
  ) then
    raise exception 'ASSERTION H3 FAILED: security_events admin-read SELECT policy missing';
  end if;

  -- I — M2: 'user.delete' passes the admin_audit_log CHECK (as
  -- postgres the insert bypasses RLS, which is exactly the
  -- service_role path the delete-account function uses).
  insert into public.admin_audit_log
    (actor_id, actor_email, action, entity, entity_id, details)
    values (_admin, 'admin-020-test@example.com',
            'user.delete', 'user', _target::text,
            '{"via": "test"}'::jsonb);
  select count(*) into _n from public.admin_audit_log
    where action = 'user.delete' and entity_id = _target::text;
  if _n < 1 then
    raise exception 'ASSERTION I FAILED: user.delete row not found after insert';
  end if;

  -- J — V2: tracks_review_guard() carries search_path = public.
  select proconfig into _cfg from pg_proc
    where proname = 'tracks_review_guard'
      and pg_function_is_visible(oid);
  if _cfg is null or not ('search_path=public' = any(_cfg)) then
    raise exception 'ASSERTION J FAILED: tracks_review_guard() has no search_path=public pin (proconfig=%)', _cfg;
  end if;

  -- Restore the target exactly (roles + profiles row) and remove the
  -- audit rows this test wrote.
  -- Delete only the rows this run created; the _base_all oldest rows
  -- for this pair (pre-existing audit history) are preserved.
  delete from public.admin_audit_log
    where entity_id = _target::text and actor_id = _admin
      and id not in (
        select id from public.admin_audit_log
        where entity_id = _target::text and actor_id = _admin
        order by created_at, id limit _base_all
      );
  delete from public.user_roles where user_id = _target;
  if _target_roles is not null then
    insert into public.user_roles (user_id, role)
    select _target, unnest(_target_roles);
  end if;
  update public.profiles
  set role = _target_profile_role, blocked = _target_profile_blocked, updated_at = now()
  where id = _target;
end $$;

commit;

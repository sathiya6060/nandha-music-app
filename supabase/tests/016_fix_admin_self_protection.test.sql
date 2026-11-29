-- ============================================================================
-- supabase/tests/016_fix_admin_self_protection.test.sql — zip-3 Task 2 (P0)
--
-- WHAT IT PROVES (run AFTER applying 016_fix_admin_self_protection.sql):
--   0. The 016 self-check is actually present in admin_set_user(),
--      AND both halves of the non-admin protection exist live:
--      trg_profiles_no_role_change (005) and
--      trg_profiles_no_blocked_change (012). FAILS on a database
--      with only 001–015 (no self-check strings) or with 012 never
--      applied live (missing trigger) — either is the pre-fix state.
--   A. A listener `update profiles set role = 'admin'` on their own
--      row is rejected, and the row is unchanged. (Regression guard
--      for the 005 half: passes on old code too — the fix must not
--      break it.)
--   B. A blocked account `update profiles set blocked = false` on
--      their own row is rejected, and the row stays blocked.
--      (Regression guard for the 012 half: passes on old code too.)
--   C1. An admin demoting THEMSELF via admin_set_user(own id,
--      'listener') is rejected. FAILS on 001–015: the call succeeds
--      and the admin loses their role — that IS the pre-fix bug.
--   C2. An admin blocking THEMSELF via admin_set_user(own id, null,
--      true) is rejected. FAILS on 001–015 the same way.
--   C3. The guard is NARROW: an admin calling admin_set_user on
--      THEMSELF with the same values ('admin', false) still
--      succeeds. (Regression guard: a blanket self-ban would break
--      legitimate no-op saves from the Users admin page.)
--
-- HOW TO RUN: Supabase dashboard → SQL Editor → paste this whole
-- file → Run. It runs in ONE transaction and cleans up after
-- itself (the listener's blocked flag and the admin's roles are
-- restored to their original values; nothing is left behind). Any
-- failed assertion raises an exception, which rolls the whole
-- transaction back.
--
-- REAL USERS, NOT SCRATCH ROWS: admin_set_user() looks the target
-- up in auth.users, so the test uses the real admin (first row in
-- user_roles with role='admin') and one real non-admin user with a
-- profiles row whose display role is not 'admin'. Both are restored
-- exactly (roles snapshotted before C3, blocked flag restored at
-- the end). No user is created or deleted.
--
-- JWT SIMULATION: the dashboard runs as postgres (RLS is bypassed,
-- so this file tests TRIGGERS + the RPC, not RLS). The trigger and
-- RPC logic read auth.uid()/is_admin(), which read the JWT claims
-- — so the test sets request.jwt.claims to the real admin's id,
-- then to the real listener's id, exactly the branches a real
-- admin's / listener's JWT takes.
-- ============================================================================

begin;

do $$
declare
  v_admin_id uuid;
  v_listener_id uuid;
  v_listener_role text;
  v_listener_blocked boolean;
  v_admin_roles text[];
  v_admin_role text;
  v_admin_blocked boolean;
  v_def text;
  v_has boolean;
  v_role text;
  v_blocked boolean;
  v_probe uuid;
begin
  -- -- Setup: one real admin, one real non-admin with a profiles ----
  -- -- row whose display role is not 'admin' (so assertion A's ------
  -- -- role change is a real change, not a no-op). -------------------
  select user_id into v_admin_id from public.user_roles
    where role = 'admin' limit 1;
  if v_admin_id is null then
    raise exception 'SETUP FAILED: no user with role admin in user_roles';
  end if;

  select u.id, p.role, coalesce(p.blocked, false)
    into v_listener_id, v_listener_role, v_listener_blocked
    from auth.users u
    join public.profiles p on p.id = u.id
    where p.role <> 'admin'
      and not exists (
        select 1 from public.user_roles r
        where r.user_id = u.id and r.role = 'admin'
      )
    limit 1;
  if v_listener_id is null then
    raise exception 'SETUP FAILED: no non-admin user with a profiles row (role <> admin)';
  end if;

  -- -- Snapshot the admin's roles + profile, for exact restore -------
  -- -- after C3 (admin_set_user rewrites user_roles wholesale). ------
  select coalesce(array_agg(role), '{}'::text[])
    into v_admin_roles from public.user_roles where user_id = v_admin_id;
  select role, coalesce(blocked, false)
    into v_admin_role, v_admin_blocked from public.profiles where id = v_admin_id;

  -- -- Assertion 0: 016 is actually applied, and the 005/012 -------
  -- -- triggers exist live. ------------------------------------------
  select pg_get_functiondef(oid) into v_def from pg_proc
    where proname = 'admin_set_user';
  if v_def is null or v_def not like '%cannot_change_own_role%' then
    raise exception 'ASSERTION 0 FAILED: admin_set_user() has no self-demote check — apply 016 first';
  end if;
  if v_def not like '%cannot_block_self%' then
    raise exception 'ASSERTION 0 FAILED: admin_set_user() has no self-block check — apply 016 first';
  end if;
  select exists (
    select 1 from information_schema.triggers
    where event_object_table = 'profiles'
      and trigger_name = 'trg_profiles_no_role_change'
  ) into v_has;
  if not v_has then
    raise exception 'ASSERTION 0 FAILED: trg_profiles_no_role_change missing live (005 not applied?)';
  end if;
  select exists (
    select 1 from information_schema.triggers
    where event_object_table = 'profiles'
      and trigger_name = 'trg_profiles_no_blocked_change'
  ) into v_has;
  if not v_has then
    raise exception 'ASSERTION 0 FAILED: trg_profiles_no_blocked_change missing live (012 not applied?)';
  end if;
  raise notice 'assertion 0 passed: 016 self-check present, both profile triggers live';

  -- -- Admin JWT simulation (needed to block the listener for B). ----
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin_id)::text, true);
  if auth.uid() is distinct from v_admin_id then
    raise exception 'SETUP FAILED: auth.uid() did not pick up the simulated admin JWT (got %)', auth.uid();
  end if;
  if not public.is_admin() then
    raise exception 'SETUP FAILED: simulated admin does not read as admin';
  end if;
  update public.profiles set blocked = true where id = v_listener_id;
  raise notice 'setup: listener % blocked (was %)', v_listener_id, v_listener_blocked;

  -- -- Listener JWT simulation. ---------------------------------------
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_listener_id)::text, true);
  if auth.uid() is distinct from v_listener_id then
    raise exception 'SETUP FAILED: auth.uid() did not pick up the simulated listener JWT (got %)', auth.uid();
  end if;
  if public.is_admin() then
    raise exception 'SETUP FAILED: simulated listener unexpectedly reads as admin';
  end if;
  raise notice 'listener simulation OK (uid %)', v_listener_id;

  -- -- Assertion A: listener role change rejected, row unchanged. ----
  begin
    update public.profiles set role = 'admin' where id = v_listener_id;
    raise exception 'ASSERTION A FAILED: listener role change to admin was NOT blocked';
  exception when raise_exception then
    if sqlerrm not like '%profiles.role may only be changed by an admin%' then
      raise exception 'ASSERTION A FAILED: unexpected error: %', sqlerrm;
    end if;
  end;
  select role into v_role from public.profiles where id = v_listener_id;
  if v_role is distinct from v_listener_role then
    raise exception 'ASSERTION A FAILED: role changed to % by the blocked update', v_role;
  end if;
  raise notice 'assertion A passed: listener role change rejected, role still %', v_listener_role;

  -- -- Assertion B: blocked listener cannot unblock themselves. ------
  begin
    update public.profiles set blocked = false where id = v_listener_id;
    raise exception 'ASSERTION B FAILED: blocked listener unblocking themselves was NOT blocked';
  exception when raise_exception then
    if sqlerrm not like '%profiles.blocked may only be changed by an admin%' then
      raise exception 'ASSERTION B FAILED: unexpected error: %', sqlerrm;
    end if;
  end;
  select role, blocked into v_role, v_blocked from public.profiles where id = v_listener_id;
  if v_role is distinct from v_listener_role then
    raise exception 'ASSERTION B FAILED: role changed to % by the blocked update', v_role;
  end if;
  if v_blocked is distinct from true then
    raise exception 'ASSERTION B FAILED: blocked changed to % by the blocked update', v_blocked;
  end if;
  raise notice 'assertion B passed: blocked listener cannot unblock themselves, still blocked';

  -- -- Back to the ADMIN JWT for C1–C3. -------------------------------
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin_id)::text, true);
  if auth.uid() is distinct from v_admin_id then
    raise exception 'SETUP FAILED: auth.uid() did not pick up the simulated admin JWT on switch-back';
  end if;

  -- -- Assertion C1: admin demoting self rejected. On 001–015 the ---
  -- -- call SUCCEEDS and the admin loses their role — the bug. -------
  begin
    select id into v_probe from public.admin_set_user(v_admin_id, 'listener', null);
    raise exception 'ASSERTION C1 FAILED: self-demotion was NOT blocked (admin_set_user succeeded)';
  exception when raise_exception then
    if sqlerrm not like '%cannot_change_own_role%' then
      raise exception 'ASSERTION C1 FAILED: unexpected error: %', sqlerrm;
    end if;
  end;
  if not public.is_admin() then
    raise exception 'ASSERTION C1 FAILED: admin lost admin rights despite the rejected call';
  end if;
  raise notice 'assertion C1 passed: self-demotion rejected, still admin';

  -- -- Assertion C2: admin blocking self rejected. --------------------
  begin
    select id into v_probe from public.admin_set_user(v_admin_id, null, true);
    raise exception 'ASSERTION C2 FAILED: self-block was NOT blocked (admin_set_user succeeded)';
  exception when raise_exception then
    if sqlerrm not like '%cannot_block_self%' then
      raise exception 'ASSERTION C2 FAILED: unexpected error: %', sqlerrm;
    end if;
  end;
  select blocked into v_blocked from public.profiles where id = v_admin_id;
  if v_blocked is distinct from v_admin_blocked then
    raise exception 'ASSERTION C2 FAILED: admin blocked flag changed to % by the rejected call', v_blocked;
  end if;
  raise notice 'assertion C2 passed: self-block rejected, blocked still %', v_admin_blocked;

  -- -- Assertion C3: narrow guard — admin no-op self-call still ------
  -- -- succeeds (same values back). -----------------------------------
  select role, blocked into v_role, v_blocked
    from public.admin_set_user(v_admin_id, 'admin', false);
  if v_role is distinct from 'admin' then
    raise exception 'ASSERTION C3 FAILED: no-op self-call returned role %, expected admin', v_role;
  end if;
  if v_blocked is distinct from false then
    raise exception 'ASSERTION C3 FAILED: no-op self-call returned blocked %, expected false', v_blocked;
  end if;
  raise notice 'assertion C3 passed: no-op self-call still succeeds';

  -- -- Cleanup (still on the admin JWT, so the triggers pass): --------
  -- -- restore the admin's exact roles + profile, restore the --------
  -- -- listener's blocked flag, clear the simulated JWT. --------------
  delete from public.user_roles where user_id = v_admin_id;
  insert into public.user_roles (user_id, role)
    select v_admin_id, unnest(v_admin_roles);
  update public.profiles
    set role = v_admin_role, blocked = v_admin_blocked, updated_at = now()
    where id = v_admin_id;
  update public.profiles set blocked = v_listener_blocked where id = v_listener_id;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'ALL TASK 2 ASSERTIONS PASSED (0: 016 + both triggers live; A: role change blocked; B: self-unblock blocked; C1: self-demote blocked; C2: self-block blocked; C3: no-op self-call works)';
end $$;

commit;

-- ============================================================================
-- Nandha Music — 041_blocked_write_rpcs.test.sql
-- Run AFTER 041_blocked_write_rpcs.sql (SQL Editor, or
-- scripts/run-sql-tests.sh against a throwaway Postgres). One
-- transaction, ROLLED BACK at the end: nothing survives.
--
--   0 — both RPC definitions carry the is_blocked() check, and no
--       write policy anywhere is unguarded.
--   A — a blocked admin cannot write through log_admin_action();
--       the same admin unblocked can (sanity).
--   B — a blocked signed-in user writes nothing through
--       record_search_miss(); unblocked and anonymous callers
--       still can (guest misses are by design, migration 031).
--
-- RLS policy behaviour itself is bypassed as postgres; the live
-- blocked-JWT PostgREST check stays a dashboard step (see the
-- migration header). The policy TEXT is asserted in section 0.
-- ============================================================================

begin;

do $$
declare
  _admin uuid;
  _listener uuid;
  _tag text := 'zz041 test ' || md5(random()::text);
  _n int;
begin
  -- 0 ------------------------------------------------------------------------
  if (select pg_get_functiondef(
        'public.log_admin_action(text, text, text, jsonb)'::regprocedure))
     not like '%is_blocked()%' then
    raise exception 'ASSERTION 0a FAILED: log_admin_action() has no blocked check — run 041 first';
  end if;
  if (select pg_get_functiondef('public.record_search_miss(text)'::regprocedure))
     not like '%is_blocked()%' then
    raise exception 'ASSERTION 0b FAILED: record_search_miss() has no blocked check — run 041 first';
  end if;
  select count(*) into _n
    from pg_policies
   where cmd <> 'SELECT'
     and coalesce(qual, '') || ' // ' || coalesce(with_check, '')
         not like '%is_blocked()%';
  if _n <> 0 then
    raise exception 'ASSERTION 0c FAILED: % write policy/policies have no is_blocked() check', _n;
  end if;

  -- Setup: real admin + real non-admin with a profiles row.
  select u.id into _admin
    from auth.users u
    join public.user_roles r on r.user_id = u.id and r.role = 'admin'
   limit 1;
  if _admin is null then
    raise exception 'SETUP FAILED: no admin user found in user_roles';
  end if;
  select u.id into _listener
    from auth.users u
    join public.profiles p on p.id = u.id
   where u.id <> _admin
     and not exists (
       select 1 from public.user_roles r
        where r.user_id = u.id and r.role = 'admin')
   limit 1;
  if _listener is null then
    raise exception 'SETUP FAILED: no non-admin user with a profiles row found';
  end if;
  insert into public.profiles (id, email, role, blocked)
  select _admin, u.email, 'admin', false from auth.users u where u.id = _admin
  on conflict (id) do nothing;

  -- A — blocked admin cannot write audit rows. The JWT is the
  -- admin's own, so the profiles blocked-change trigger (012)
  -- lets the setup update through.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', _admin, 'role', 'authenticated')::text,
    true);
  update public.profiles set blocked = true, updated_at = now() where id = _admin;
  begin
    perform public.log_admin_action('track.update', 'track', _tag, '{}'::jsonb);
    raise exception 'ASSERTION A1 FAILED: blocked admin could still call log_admin_action()';
  exception when sqlstate '42501' then
    if sqlerrm <> 'blocked' then
      raise exception 'ASSERTION A1 FAILED: log_admin_action() raised % instead of ''blocked''', sqlerrm;
    end if;
  end;
  if exists (select 1 from public.admin_audit_log where entity_id = _tag) then
    raise exception 'ASSERTION A2 FAILED: blocked admin wrote an audit row';
  end if;

  -- A sanity: unblocked, the same call writes.
  update public.profiles set blocked = false, updated_at = now() where id = _admin;
  perform public.log_admin_action('track.update', 'track', _tag, '{}'::jsonb);
  if not exists (select 1 from public.admin_audit_log where entity_id = _tag) then
    raise exception 'ASSERTION A3 FAILED: unblocked admin could not log an action';
  end if;

  -- B — blocked signed-in user writes no search miss. (Blocking
  -- the listener as the admin JWT passes the 012 trigger.)
  update public.profiles set blocked = true, updated_at = now() where id = _listener;
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', _listener, 'role', 'authenticated')::text,
    true);
  perform public.record_search_miss(_tag);
  if exists (select 1 from public.search_misses where query = _tag) then
    raise exception 'ASSERTION B1 FAILED: blocked user wrote a search miss';
  end if;

  -- B sanity: unblocked listener and anonymous guest still write.
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', _admin, 'role', 'authenticated')::text,
    true);
  update public.profiles set blocked = false, updated_at = now() where id = _listener;
  perform set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', _listener, 'role', 'authenticated')::text,
    true);
  perform public.record_search_miss(_tag);
  if not exists (select 1 from public.search_misses where query = _tag) then
    raise exception 'ASSERTION B2 FAILED: unblocked user could not record a search miss';
  end if;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform public.record_search_miss(_tag || ' guest');
  if not exists (select 1 from public.search_misses where query = _tag || ' guest') then
    raise exception 'ASSERTION B3 FAILED: anonymous guest miss must still be recorded (031)';
  end if;
end $$;

rollback;

-- ============================================================================
-- Nandha Music — 034_site_settings.test.sql
-- Run AFTER 034_site_settings.sql (SQL Editor, or scripts/run-sql-tests.sh
-- against a throwaway Postgres). One transaction, ROLLED BACK at the end:
-- nothing this test writes survives. Any failed assertion raises.
--
--   0 — table exists, RLS on, exactly two policies (public read; admin
--       write with is_admin() AND NOT is_blocked() in USING + WITH CHECK),
--       both triggers exist.
--   P — privileges: anon SELECT only; authenticated SELECT + INSERT +
--       UPDATE + DELETE (RLS is the row gate).
--   A — as anon (SET LOCAL ROLE anon): reads work, every write is refused.
--   L — as a real non-admin listener (SET LOCAL ROLE authenticated + JWT
--       claims): reads work, insert is refused by RLS, update/delete
--       touch zero rows.
--   W — as the real admin: upsert works; updated_by is the admin (the
--       client cannot choose it); an audit row ('artist.update',
--       details.event = 'site_settings') is written; unknown key, a
--       non-object value and an oversized value are refused.
-- Real users come from auth.users / user_roles (the CI seed provides an
-- admin and a listener), never random UUIDs (updated_by is an FK).
-- ============================================================================

begin;

-- 0 + P ----------------------------------------------------------------------
do $$
declare
  _n int;
begin
  if to_regclass('public.site_settings') is null then
    raise exception 'ASSERTION 0a FAILED: public.site_settings does not exist — run 034 first';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.site_settings'::regclass) then
    raise exception 'ASSERTION 0b FAILED: RLS is not enabled on site_settings';
  end if;
  select count(*) into _n from pg_policies
    where schemaname = 'public' and tablename = 'site_settings';
  if _n <> 2 then
    raise exception 'ASSERTION 0c FAILED: site_settings must have exactly 2 policies, has %', _n;
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'site_settings'
      and policyname = 'site_settings: public read' and cmd = 'SELECT'
      and roles @> array['anon', 'authenticated']::name[]
  ) then
    raise exception 'ASSERTION 0d FAILED: public-read SELECT policy for anon + authenticated missing';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'site_settings'
      and policyname = 'site_settings: admin write' and cmd = 'ALL'
      and roles = array['authenticated']::name[]
      and qual like '%is_admin()%' and qual like '%is_blocked()%'
      and with_check like '%is_admin()%' and with_check like '%is_blocked()%'
  ) then
    raise exception 'ASSERTION 0e FAILED: admin-write ALL policy (is_admin and not is_blocked, USING + WITH CHECK) missing';
  end if;
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.site_settings'::regclass and tgname = 'trg_site_settings_stamp' and not tgisinternal
  ) or not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.site_settings'::regclass and tgname = 'trg_site_settings_audit' and not tgisinternal
  ) then
    raise exception 'ASSERTION 0f FAILED: stamp and audit triggers must exist on site_settings';
  end if;

  if not has_table_privilege('anon', 'public.site_settings', 'select') then
    raise exception 'ASSERTION P1 FAILED: anon needs SELECT on site_settings (public pages read it)';
  end if;
  if has_table_privilege('anon', 'public.site_settings', 'insert')
     or has_table_privilege('anon', 'public.site_settings', 'update')
     or has_table_privilege('anon', 'public.site_settings', 'delete') then
    raise exception 'ASSERTION P2 FAILED: anon must not INSERT/UPDATE/DELETE site_settings';
  end if;
  if not has_table_privilege('authenticated', 'public.site_settings', 'select')
     or not has_table_privilege('authenticated', 'public.site_settings', 'insert')
     or not has_table_privilege('authenticated', 'public.site_settings', 'update')
     or not has_table_privilege('authenticated', 'public.site_settings', 'delete') then
    raise exception 'ASSERTION P3 FAILED: authenticated needs SELECT/INSERT/UPDATE/DELETE (RLS gates rows)';
  end if;
end $$;

-- Setup: resolve the real admin + a real non-admin, non-blocked listener.
select set_config('nm034.admin', (
  select u.id::text from auth.users u
  join public.user_roles r on r.user_id = u.id and r.role = 'admin'
  left join public.profiles p on p.id = u.id
  where coalesce(p.blocked, false) = false
  limit 1
), true);
select set_config('nm034.listener', (
  select u.id::text from auth.users u
  left join public.profiles p on p.id = u.id
  where not exists (select 1 from public.user_roles r where r.user_id = u.id and r.role = 'admin')
    and coalesce(p.blocked, false) = false
  limit 1
), true);
do $$
begin
  if coalesce(current_setting('nm034.admin', true), '') = '' then
    raise exception 'SETUP FAILED: no non-blocked admin user found in user_roles';
  end if;
  if coalesce(current_setting('nm034.listener', true), '') = '' then
    raise exception 'SETUP FAILED: no non-admin, non-blocked user found in auth.users';
  end if;
end $$;

-- Start from a known state (rolled back at the end).
delete from public.site_settings;
insert into public.site_settings (key, value) values ('site', '{"announcement":"zz034 seed"}');

-- A — anon -------------------------------------------------------------------
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
do $$
declare
  _n int;
begin
  select count(*) into _n from public.site_settings where key = 'site';
  if _n <> 1 then
    raise exception 'ASSERTION A1 FAILED: anon must read the site row, saw %', _n;
  end if;
  begin
    insert into public.site_settings (key, value) values ('song_of_day', '{"trackId":"x"}');
    raise exception 'ASSERTION A2 FAILED: anon insert was allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.site_settings set value = '{"announcement":"anon"}' where key = 'site';
    raise exception 'ASSERTION A3 FAILED: anon update was allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- L — non-admin listener -----------------------------------------------------
select set_config(
  'request.jwt.claims',
  json_build_object('sub', current_setting('nm034.listener'), 'role', 'authenticated')::text,
  true
);
set local role authenticated;
do $$
declare
  _n int;
begin
  select count(*) into _n from public.site_settings where key = 'site';
  if _n <> 1 then
    raise exception 'ASSERTION L1 FAILED: a listener must read the site row, saw %', _n;
  end if;
  begin
    insert into public.site_settings (key, value) values ('song_of_day', '{"trackId":"x"}');
    raise exception 'ASSERTION L2 FAILED: a non-admin insert was allowed';
  exception when insufficient_privilege then null;
  end;
  update public.site_settings set value = '{"announcement":"listener"}' where key = 'site';
  get diagnostics _n = row_count;
  if _n <> 0 then
    raise exception 'ASSERTION L3 FAILED: a non-admin update touched % rows', _n;
  end if;
  delete from public.site_settings where key = 'site';
  get diagnostics _n = row_count;
  if _n <> 0 then
    raise exception 'ASSERTION L4 FAILED: a non-admin delete touched % rows', _n;
  end if;
end $$;
reset role;

-- W — admin ------------------------------------------------------------------
select set_config(
  'request.jwt.claims',
  json_build_object('sub', current_setting('nm034.admin'), 'role', 'authenticated')::text,
  true
);
set local role authenticated;
do $$
declare
  _admin uuid := current_setting('nm034.admin')::uuid;
  _by uuid;
  _value jsonb;
  _n int;
begin
  -- Upsert (the client's write shape); the client-supplied author is ignored.
  insert into public.site_settings (key, value, updated_by)
    values ('site', '{"announcement":"zz034 admin","bioEn":"x"}', null)
    on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by;
  select updated_by, value into _by, _value from public.site_settings where key = 'site';
  if _by is distinct from _admin then
    raise exception 'ASSERTION W1 FAILED: updated_by must be the admin (auth.uid()), got %', _by;
  end if;
  if _value ->> 'announcement' <> 'zz034 admin' then
    raise exception 'ASSERTION W2 FAILED: admin upsert did not store the value';
  end if;

  insert into public.site_settings (key, value)
    values ('song_of_day', '{"date":"Thu Dec 10 2026","trackId":"zz034-track"}')
    on conflict (key) do update set value = excluded.value;

  -- Audit rows (admin may read admin_audit_log).
  select count(*) into _n from public.admin_audit_log
    where actor_id = _admin
      and action = 'artist.update' and entity = 'artist'
      and details ->> 'event' = 'site_settings'
      and details ->> 'key' = 'site'
      and details -> 'changed_fields' ? 'announcement'
      and created_at >= now() - interval '1 minute';
  if _n < 1 then
    raise exception 'ASSERTION W3 FAILED: no site_settings audit row for the site update';
  end if;
  select count(*) into _n from public.admin_audit_log
    where actor_id = _admin
      and details ->> 'event' = 'site_settings'
      and details ->> 'key' = 'song_of_day'
      and details ->> 'track_id' = 'zz034-track';
  if _n < 1 then
    raise exception 'ASSERTION W4 FAILED: no site_settings audit row for the Song of the Day';
  end if;

  -- Shape guards.
  begin
    insert into public.site_settings (key, value) values ('other', '{}');
    raise exception 'ASSERTION W5 FAILED: an unknown key was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.site_settings set value = '["not","an","object"]' where key = 'site';
    raise exception 'ASSERTION W6 FAILED: a non-object value was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.site_settings
      set value = jsonb_build_object(
        'bioEn',
        (select string_agg(md5(i::text), '') from generate_series(1, 3000) as g(i))
      )
      where key = 'site';
    raise exception 'ASSERTION W7 FAILED: a value over 32 KB was accepted';
  exception when check_violation then null;
  end;

  -- Admin delete works (and is audited).
  delete from public.site_settings where key = 'song_of_day';
  get diagnostics _n = row_count;
  if _n <> 1 then
    raise exception 'ASSERTION W8 FAILED: admin delete touched % rows', _n;
  end if;
end $$;
reset role;

rollback;

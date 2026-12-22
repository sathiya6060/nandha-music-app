-- ============================================================================
-- Nandha Music — 040_rls_anti_loop.test.sql (22 Dec 2026)
-- Anti-issue-loop DB gate (Splinter/advisors equivalent that runs in the
-- existing CI `sql` job on a throwaway Postgres, migration-from-empty):
--   1. Every public table has RLS enabled. A new table without RLS = red.
--   2. No write policy (INSERT/UPDATE/DELETE/ALL) is permissive
--      USING(true)/WITH CHECK(true) for anon/authenticated/public.
--      Public SELECT(true) catalog reads stay allowed (artists etc.).
--   3. Two-user IDOR proof on liked_tracks: user B cannot read or delete
--      user A's row; anon cannot read it either.
-- Forced failure: add a table without RLS or a USING(true) write policy in
-- a migration -> this test raises -> CI sql job red. Rolled back.
-- ============================================================================

begin;

do $$
declare
  bad text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into bad
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  if bad is not null then
    raise exception 'ASSERTION FAILED: public tables without RLS: %', bad;
  end if;

  select string_agg(format('%s.%s (%s)', schemaname, tablename, policyname), ', ')
    into bad
  from pg_policies
  where schemaname = 'public'
    and cmd <> 'SELECT'
    and (qual = 'true' or with_check = 'true')
    and roles && array['anon', 'authenticated', 'public']::name[];
  if bad is not null then
    raise exception 'ASSERTION FAILED: permissive write policies: %', bad;
  end if;
end $$;

-- Two-user IDOR proof (throwaway DB only; CI seed users aaaa/bbbb).
insert into auth.users (id, email, email_confirmed_at) values
  ('cccccccc-0000-0000-0000-000000000003', 'ci-user-a@example.invalid', now()),
  ('dddddddd-0000-0000-0000-000000000004', 'ci-user-b@example.invalid', now())
on conflict (id) do nothing;

insert into public.tracks (slug, title_en, artist_id, duration_sec, status)
select 'ci-rls-anti-loop-track', 'CI RLS Track', id, 60, 'published'
from public.artists limit 1
on conflict (slug) do nothing;

insert into public.liked_tracks (user_id, track_id)
select 'cccccccc-0000-0000-0000-000000000003', id
from public.tracks where slug = 'ci-rls-anti-loop-track'
on conflict do nothing;

-- As user B: A's like is invisible and undeletable.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"dddddddd-0000-0000-0000-000000000004","role":"authenticated"}', true);
do $$
declare n int;
begin
  select count(*) into n from public.liked_tracks
  where user_id = 'cccccccc-0000-0000-0000-000000000003';
  if n <> 0 then
    raise exception 'ASSERTION FAILED: IDOR read - user B sees user A liked_tracks (%)', n;
  end if;
  delete from public.liked_tracks
  where user_id = 'cccccccc-0000-0000-0000-000000000003';
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'ASSERTION FAILED: IDOR delete - user B deleted user A liked_tracks (%)', n;
  end if;
end $$;
reset role;

-- As anon: no liked_tracks rows at all.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
declare n int;
begin
  select count(*) into n from public.liked_tracks;
  if n <> 0 then
    raise exception 'ASSERTION FAILED: anon sees liked_tracks rows (%)', n;
  end if;
end $$;
reset role;

rollback;

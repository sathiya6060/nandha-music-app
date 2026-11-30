-- ============================================================================
-- Nandha Music — 019_fix_anon_is_blocked_grant.test.sql
-- Run AFTER 019_fix_anon_is_blocked_grant.sql in the Supabase SQL Editor.
-- Conventions (015/016/017/018 tests): one transaction; on ANY failure
-- the transaction rolls back (nothing changes). This test only READS,
-- so it ends with ROLLBACK even on success — there is nothing to keep.
--
-- Sections:
--   0 — 019 is applied (anon can execute is_blocked()).
--   A — the guest catalog reads work as role anon (the live regression:
--       albums/tracks/playlists/lyrics SELECTs failed with 42501
--       "permission denied for function is_blocked" until the grant).
--
-- What this CANNOT test (RLS is evaluated as the SQL Editor's postgres
-- role unless SET ROLE is used — this test DOES use SET LOCAL ROLE
-- anon, so the role and the RLS evaluation match a real anonymous
-- request; what it cannot reproduce is the PostgREST layer itself).
-- The parent's live check is the anon probe: select id from
-- albums/tracks/playlists/lyrics with the publishable key must return
-- rows, not 42501.
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 0 — assert 019 is applied. On a database with only 001–018 this raises.
-- ---------------------------------------------------------------------------
do $$
begin
  if not has_function_privilege('anon', 'public.is_blocked()', 'execute') then
    raise exception 'ASSERTION 0 FAILED: anon cannot execute is_blocked() — run 019 first';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- A — guest catalog reads as role anon. SET LOCAL ROLE confines the
-- role change to this transaction; auth.uid() is null (no JWT is set
-- here), exactly like a real anonymous request. The counts themselves
-- are irrelevant — reaching the end of the block means every SELECT
-- evaluated without a 42501.
-- ---------------------------------------------------------------------------
set local role anon;
do $$
declare
  _n int;
begin
  select count(*) into _n from public.albums where status = 'published';
  select count(*) into _n from public.tracks where status = 'published';
  select count(*) into _n from public.playlists where is_curated = true;
  select count(*) into _n from public.lyrics;
  select count(*) into _n from public.artists;
end $$;
reset role;

rollback;

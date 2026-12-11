-- ============================================================================
-- Nandha Music — 031_search_misses.test.sql
-- Run AFTER 031_search_misses.sql (SQL Editor, or scripts/run-sql-tests.sh
-- against a throwaway Postgres). One transaction, ROLLED BACK at the end:
-- nothing this test writes survives. Any failed assertion raises.
--
--   0 — table + RPC exist, RLS on, exactly one policy (admin SELECT).
--   P — privileges: anon has no table privilege; authenticated has
--       SELECT only (no INSERT/UPDATE/DELETE); both may EXECUTE the RPC;
--       the RPC is SECURITY DEFINER with search_path pinned.
--   R — RPC behaviour as an anon caller: normalises (trim, lower,
--       collapse spaces), ignores empty / >100 chars, dedupes the same
--       query within 60 s, accepts a different query.
-- ============================================================================

begin;

do $$
declare
  _n int;
  _cfg text[];
  _definer boolean;
  _tag text := 'zz031 test ' || md5(random()::text);
begin
  -- 0 ------------------------------------------------------------------------
  if to_regclass('public.search_misses') is null then
    raise exception 'ASSERTION 0a FAILED: public.search_misses does not exist — run 031 first';
  end if;
  if to_regprocedure('public.record_search_miss(text)') is null then
    raise exception 'ASSERTION 0b FAILED: public.record_search_miss(text) does not exist';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.search_misses'::regclass) then
    raise exception 'ASSERTION 0c FAILED: RLS is not enabled on search_misses';
  end if;
  select count(*) into _n from pg_policies
    where schemaname = 'public' and tablename = 'search_misses';
  if _n <> 1 then
    raise exception 'ASSERTION 0d FAILED: search_misses must have exactly 1 policy, has %', _n;
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'search_misses'
      and policyname = 'search_misses: admin read' and cmd = 'SELECT'
      and qual like '%is_admin()%'
  ) then
    raise exception 'ASSERTION 0e FAILED: admin-read SELECT policy (is_admin) missing';
  end if;

  -- P ------------------------------------------------------------------------
  if has_table_privilege('anon', 'public.search_misses', 'select')
     or has_table_privilege('anon', 'public.search_misses', 'insert') then
    raise exception 'ASSERTION P1 FAILED: anon must hold no privilege on search_misses';
  end if;
  if not has_table_privilege('authenticated', 'public.search_misses', 'select') then
    raise exception 'ASSERTION P2 FAILED: authenticated needs table SELECT (admin reads via policy)';
  end if;
  if has_table_privilege('authenticated', 'public.search_misses', 'insert')
     or has_table_privilege('authenticated', 'public.search_misses', 'update')
     or has_table_privilege('authenticated', 'public.search_misses', 'delete') then
    raise exception 'ASSERTION P3 FAILED: authenticated must not INSERT/UPDATE/DELETE search_misses directly';
  end if;
  if not has_function_privilege('anon', 'public.record_search_miss(text)', 'execute')
     or not has_function_privilege('authenticated', 'public.record_search_miss(text)', 'execute') then
    raise exception 'ASSERTION P4 FAILED: anon and authenticated need EXECUTE on record_search_miss';
  end if;
  select prosecdef, proconfig into _definer, _cfg from pg_proc
    where oid = 'public.record_search_miss(text)'::regprocedure;
  if not _definer then
    raise exception 'ASSERTION P5 FAILED: record_search_miss must be SECURITY DEFINER';
  end if;
  if _cfg is null or not ('search_path=public' = any(_cfg)) then
    raise exception 'ASSERTION P6 FAILED: record_search_miss has no search_path=public pin (proconfig=%)', _cfg;
  end if;

  -- R ------------------------------------------------------------------------
  -- Anonymous caller (no sub claim).
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);

  perform public.record_search_miss('   ' || upper(_tag) || '   ');
  select count(*) into _n from public.search_misses where query = _tag;
  if _n <> 1 then
    raise exception 'ASSERTION R1 FAILED: normalised query should be stored once, found %', _n;
  end if;

  -- Same query again within 60 s (different case/spacing) -> ignored.
  perform public.record_search_miss(replace(_tag, ' ', '   '));
  select count(*) into _n from public.search_misses where query = _tag;
  if _n <> 1 then
    raise exception 'ASSERTION R2 FAILED: duplicate within 60 s must be ignored, found %', _n;
  end if;

  -- Empty, whitespace-only, null and >100 chars -> ignored, no error.
  select count(*) into _n from public.search_misses;
  perform public.record_search_miss('');
  perform public.record_search_miss('     ');
  perform public.record_search_miss(null);
  perform public.record_search_miss(repeat('x', 101));
  if (select count(*) from public.search_misses) <> _n then
    raise exception 'ASSERTION R3 FAILED: empty/null/too-long queries must not be stored';
  end if;

  -- A different query is stored.
  perform public.record_search_miss(_tag || ' two');
  select count(*) into _n from public.search_misses where query = _tag || ' two';
  if _n <> 1 then
    raise exception 'ASSERTION R4 FAILED: a different query should be stored, found %', _n;
  end if;
end $$;

rollback;

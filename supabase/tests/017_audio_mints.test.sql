-- ============================================================================
-- supabase/tests/017_audio_mints.test.sql — zip-3 Task 3 (P0)
--
-- WHAT IT PROVES (run AFTER applying 017_audio_mint_limits.sql):
--   0. The 017 objects actually exist: check_audio_mint_rate(),
--      audio_mints / audio_mint_flags / audio_mint_log (all with RLS
--      enabled), and the audio_mint_burst_alert view. FAILS on a
--      database with only 001–016 — that IS the pre-fix state.
--   A. The first 60 mints in an hour for one user are all allowed,
--      hour_count 1..60.
--   B. The 61st mint in the hour is REJECTED (allowed=false,
--      hour_count=61, flagged=false) and writes NO flag row.
--      FAILS on 001–016: the function does not exist at all.
--   C. The 201st mint in the hour is rejected AND flagged
--      (flagged=true) and a row lands in audio_mint_flags with
--      mint_count=201.
--   D. A different user is unaffected by the first user's limit
--      (first call allowed, hour_count=1).
--   E. Buckets older than one hour do NOT count: a user with a
--      500-count bucket from 2 hours ago still gets allowed=true,
--      hour_count=1 on their next mint.
--   F. The burst view fires at >30 distinct tracks in 10 minutes
--      (31 distinct → listed) and stays silent at exactly 30.
--   G. A null user id is rejected outright (user_required).
--
-- HOW TO RUN: Supabase dashboard → SQL Editor → paste this whole
-- file → Run. It runs in ONE transaction and ROLLS ITSELF BACK at
-- the end, so no mint, flag or log row is left behind. Any failed
-- assertion raises an exception, which also rolls everything back.
-- The users here are random UUIDs, not real accounts: the rate
-- function takes a user id directly and never touches auth.users.
-- ============================================================================

begin;

do $$
declare
  v_u1 uuid := gen_random_uuid();
  v_u2 uuid := gen_random_uuid();
  v_u3 uuid := gen_random_uuid();
  v_u4 uuid := gen_random_uuid();
  v_u5 uuid := gen_random_uuid();
  v_allowed boolean;
  v_count integer;
  v_flagged boolean;
  v_def text;
  v_has boolean;
  v_n integer;
  v_i integer;
begin
  -- -- Assertion 0: 017 is actually applied. -------------------------
  select pg_get_functiondef(oid) into v_def from pg_proc
    where proname = 'check_audio_mint_rate';
  if v_def is null or v_def not like '%audio_mints%' then
    raise exception 'ASSERTION 0 FAILED: check_audio_mint_rate() missing or wrong — apply 017 first';
  end if;
  for v_i in 1..3 loop
    select exists (
      select 1 from information_schema.tables
      where table_schema = 'public'
        and table_name = (array['audio_mints', 'audio_mint_flags', 'audio_mint_log'])[v_i]
    ) into v_has;
    if not v_has then
      raise exception 'ASSERTION 0 FAILED: table % missing — apply 017 first', (array['audio_mints', 'audio_mint_flags', 'audio_mint_log'])[v_i];
    end if;
    select relrowsecurity into v_has from pg_class
      where relname = (array['audio_mints', 'audio_mint_flags', 'audio_mint_log'])[v_i]
        and relnamespace = 'public'::regnamespace;
    if not v_has then
      raise exception 'ASSERTION 0 FAILED: RLS not enabled on %', (array['audio_mints', 'audio_mint_flags', 'audio_mint_log'])[v_i];
    end if;
  end loop;
  select exists (
    select 1 from information_schema.views
    where table_schema = 'public'
      and table_name = 'audio_mint_burst_alert'
  ) into v_has;
  if not v_has then
    raise exception 'ASSERTION 0 FAILED: view audio_mint_burst_alert missing — apply 017 first';
  end if;
  raise notice 'assertion 0 passed: 017 function + 3 tables (RLS on) + burst view present';

  -- -- Assertion A: first 60 mints allowed, hour_count 1..60. --------
  for v_i in 1..60 loop
    select allowed, hour_count, flagged
      into v_allowed, v_count, v_flagged
      from public.check_audio_mint_rate(v_u1);
    if not v_allowed or v_count is distinct from v_i or v_flagged then
      raise exception 'ASSERTION A FAILED: mint % returned allowed=%, hour_count=%, flagged=% (expected true, %, false)', v_i, v_allowed, v_count, v_flagged, v_i;
    end if;
  end loop;
  raise notice 'assertion A passed: 60 mints allowed, hour_count 1..60';

  -- -- Assertion B: 61st mint rejected, not flagged, no flag row. ----
  select allowed, hour_count, flagged
    into v_allowed, v_count, v_flagged
    from public.check_audio_mint_rate(v_u1);
  if v_allowed or v_count is distinct from 61 or v_flagged then
    raise exception 'ASSERTION B FAILED: 61st mint returned allowed=%, hour_count=%, flagged=% (expected false, 61, false)', v_allowed, v_count, v_flagged;
  end if;
  select count(*) into v_n from public.audio_mint_flags where user_id = v_u1;
  if v_n is distinct from 0 then
    raise exception 'ASSERTION B FAILED: flag row written at 61 mints (expected none before 201)';
  end if;
  raise notice 'assertion B passed: 61st mint rejected (429), not flagged';

  -- -- Assertion C: 201st mint rejected AND flagged. -----------------
  -- (61 already counted; calls 62..201 = 140 more.)
  for v_i in 62..201 loop
    select allowed, hour_count, flagged
      into v_allowed, v_count, v_flagged
      from public.check_audio_mint_rate(v_u1);
    if v_i < 201 and (v_allowed or v_flagged) then
      raise exception 'ASSERTION C FAILED: mint % returned allowed=%, flagged=% (expected false, false before 201)', v_i, v_allowed, v_flagged;
    end if;
  end loop;
  if v_allowed or v_count is distinct from 201 or not v_flagged then
    raise exception 'ASSERTION C FAILED: 201st mint returned allowed=%, hour_count=%, flagged=% (expected false, 201, true)', v_allowed, v_count, v_flagged;
  end if;
  select mint_count into v_n from public.audio_mint_flags
    where user_id = v_u1;
  if v_n is distinct from 201 then
    raise exception 'ASSERTION C FAILED: flag row mint_count=% (expected 201)', v_n;
  end if;
  raise notice 'assertion C passed: 201st mint rejected + flagged, flag row mint_count=201';

  -- -- Assertion D: another user is unaffected. ----------------------
  select allowed, hour_count, flagged
    into v_allowed, v_count, v_flagged
    from public.check_audio_mint_rate(v_u2);
  if not v_allowed or v_count is distinct from 1 or v_flagged then
    raise exception 'ASSERTION D FAILED: other user first mint returned allowed=%, hour_count=%, flagged=% (expected true, 1, false)', v_allowed, v_count, v_flagged;
  end if;
  raise notice 'assertion D passed: per-user isolation holds';

  -- -- Assertion E: buckets older than an hour do not count. ---------
  insert into public.audio_mints (user_id, minute_bucket, count)
    values (v_u3, date_trunc('minute', now() - interval '2 hours'), 500);
  select allowed, hour_count, flagged
    into v_allowed, v_count, v_flagged
    from public.check_audio_mint_rate(v_u3);
  if not v_allowed or v_count is distinct from 1 or v_flagged then
    raise exception 'ASSERTION E FAILED: user with a 2-hour-old 500-count bucket got allowed=%, hour_count=%, flagged=% (expected true, 1, false)', v_allowed, v_count, v_flagged;
  end if;
  raise notice 'assertion E passed: stale buckets ignored, rolling hour works';

  -- -- Assertion F: burst view fires at 31 distinct tracks, --------
  -- -- silent at 30. --------------------------------------------------
  for v_i in 1..31 loop
    insert into public.audio_mint_log (user_id, track_id, file_name, expires_in_seconds)
      values (v_u4, gen_random_uuid(), 'track-' || v_i || '.mp3', 90);
  end loop;
  for v_i in 1..30 loop
    insert into public.audio_mint_log (user_id, track_id, file_name, expires_in_seconds)
      values (v_u5, gen_random_uuid(), 'track-' || v_i || '.mp3', 90);
  end loop;
  select distinct_tracks into v_n from public.audio_mint_burst_alert
    where user_id = v_u4;
  if v_n is distinct from 31 then
    raise exception 'ASSERTION F FAILED: burst view shows % distinct tracks for the 31-track user (expected 31)', v_n;
  end if;
  select count(*) into v_n from public.audio_mint_burst_alert
    where user_id = v_u5;
  if v_n is distinct from 0 then
    raise exception 'ASSERTION F FAILED: burst view listed the 30-track user (threshold is >30)';
  end if;
  raise notice 'assertion F passed: burst view fires at 31 distinct tracks, silent at 30';

  -- -- Assertion G: null user rejected. ------------------------------
  begin
    perform public.check_audio_mint_rate(null);
    raise exception 'ASSERTION G FAILED: null user id was NOT rejected';
  exception when raise_exception then
    if sqlerrm not like '%user_required%' then
      raise exception 'ASSERTION G FAILED: unexpected error: %', sqlerrm;
    end if;
  end;
  raise notice 'assertion G passed: null user rejected';

  raise notice 'ALL TASK 3 ASSERTIONS PASSED (0: 017 objects live; A: 60 allowed; B: 61st rejected; C: 201st flagged; D: per-user isolation; E: rolling hour; F: burst view >30; G: null user rejected)';
end $$;

-- Roll back: the test proves the logic and leaves no mint, flag or
-- log row behind.
rollback;

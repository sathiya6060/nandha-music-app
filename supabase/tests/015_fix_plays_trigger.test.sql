-- ============================================================================
-- supabase/tests/015_fix_plays_trigger.test.sql — zip-3 Task 1 (P0)
--
-- WHAT IT PROVES (run AFTER applying 015_fix_plays_trigger.sql):
--   A. A play_events insert as a NON-ADMIN succeeds and tracks.plays
--      increments by 1 — and the track STAYS published (the 013
--      guard must not demote it on the nested plays update).
--      FAILS on a database with only 001–014: the insert aborts with
--      P0001 'tracks.plays may only be changed by an admin'.
--   B. A DIRECT `update tracks set plays = 999` as a non-admin is
--      STILL rejected, and plays is unchanged. (Regression guard:
--      passes on old code too — the fix must not open the hole.)
--   C. A non-admin UPDATE that tries to change a draft track's
--      status to 'published' is STILL clamped back to 'draft' by
--      the 013 review guard. (Regression guard for part 2 of 015:
--      passes on old code too — the guard's intent is unchanged.)
--   0. The 015 function bodies are actually present (guards against
--      running this test on a database where 015 was never applied
--      and misreading a pass).
--
-- HOW TO RUN: Supabase dashboard → SQL Editor → paste this whole
-- file → Run. It runs in ONE transaction and cleans up after
-- itself (scratch tracks + their play_events rows are deleted;
-- nothing is left behind). Any failed assertion raises an
-- exception, which rolls the whole transaction back.
--
-- LISTENER SIMULATION: the dashboard runs as postgres (RLS is
-- bypassed, so this file tests TRIGGERS, not RLS). The trigger
-- logic reads auth.uid()/is_admin(), which read the JWT claims —
-- so the test sets request.jwt.claims to a fresh random UUID that
-- has no admin role, exactly the branch a listener's JWT takes.
-- If assertion -1 (auth.uid() equals the simulated listener) fails
-- on your setup, the JWT simulation does not work there: assertions
-- A and B are still valid with auth.uid() NULL (postgres), but C
-- needs a real listener JWT — run it from the app instead.
-- ============================================================================

begin;

do $$
declare
  v_artist_id uuid;
  v_listener_id uuid := gen_random_uuid();
  v_track_id uuid;
  v_draft_id uuid;
  v_plays bigint;
  v_status text;
  v_def text;
begin
  -- -- Setup: scratch tracks (created BEFORE the JWT is set, so the --
  -- -- 013 guard bypasses as postgres and the published row really --
  -- -- starts published). -------------------------------------------
  select id into v_artist_id from public.artists limit 1;
  if v_artist_id is null then
    raise exception 'SETUP FAILED: no artist row — seed an artist first';
  end if;

  insert into public.tracks (slug, title_en, artist_id, duration_sec, status, plays)
  values ('task1-prove-' || substr(md5(random()::text), 1, 8),
          'Task 1 prove track', v_artist_id, 60, 'published', 0)
  returning id into v_track_id;

  insert into public.tracks (slug, title_en, artist_id, duration_sec, status, plays)
  values ('task1-prove-draft-' || substr(md5(random()::text), 1, 8),
          'Task 1 prove draft', v_artist_id, 60, 'draft', 0)
  returning id into v_draft_id;

  -- -- Listener simulation: auth.uid() must read the JWT sub. --------
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_listener_id)::text, true);
  if auth.uid() is distinct from v_listener_id then
    raise exception 'SETUP FAILED: auth.uid() did not pick up the simulated listener JWT (got %)', auth.uid();
  end if;
  if public.is_admin() then
    raise exception 'SETUP FAILED: simulated listener unexpectedly reads as admin';
  end if;
  raise notice 'listener simulation OK (uid %)', v_listener_id;

  -- -- Assertion 0: 015 is actually applied. -------------------------
  select pg_get_functiondef(oid) into v_def from pg_proc
    where proname = 'forbid_non_admin_plays_change';
  if v_def is null or v_def not like '%pg_trigger_depth()%' then
    raise exception 'ASSERTION 0 FAILED: forbid_non_admin_plays_change() has no pg_trigger_depth() guard — apply 015 first';
  end if;
  select pg_get_functiondef(oid) into v_def from pg_proc
    where proname = 'tracks_review_guard';
  if v_def is null or v_def not like '%is distinct from old.status%' then
    raise exception 'ASSERTION 0 FAILED: tracks_review_guard() has no status-change guard — apply 015 first';
  end if;
  raise notice 'assertion 0 passed: 015 function bodies present';

  -- -- Assertion A: listener play insert succeeds, plays +1, --------
  -- -- and the track STAYS published. On 001–014 the insert aborts --
  -- -- here with P0001 (the 005 guard) — that IS the pre-fix bug. ----
  -- NOTE: user_id is NULL on purpose — play_events.user_id is an
  -- FK to auth.users, and the simulated listener uuid is not a real
  -- auth user (an FK violation would mask the trigger behaviour).
  -- NULL is what 005 allows and what flushPlays sends for
  -- unattributed rows; the trigger chain does not look at user_id.
  insert into public.play_events (track_id, user_id, count)
  values (v_track_id, null, 1);

  select plays, status into v_plays, v_status from public.tracks where id = v_track_id;
  if v_plays is distinct from 1 then
    raise exception 'ASSERTION A FAILED: plays is % after one listener play, expected 1', v_plays;
  end if;
  if v_status is distinct from 'published' then
    raise exception 'ASSERTION A FAILED: status is % after one listener play, expected published (013 guard demoted it)', v_status;
  end if;
  raise notice 'assertion A passed: listener insert succeeded, plays 0 -> 1, still published';

  -- -- Assertion B: direct plays update by a non-admin is still ------
  -- -- rejected, and plays is unchanged. ------------------------------
  -- NOTE: the trigger raises P0001 with 'may only be changed by an
  -- admin'; the handler below swallows ONLY that error. Any other
  -- error (or no error at all) re-raises as an assertion failure.
  begin
    update public.tracks set plays = 999 where id = v_track_id;
    raise exception 'ASSERTION B FAILED: direct plays update was NOT blocked';
  exception when raise_exception then
    if sqlerrm not like '%may only be changed by an admin%' then
      raise exception 'ASSERTION B FAILED: unexpected error: %', sqlerrm;
    end if;
  end;
  select plays into v_plays from public.tracks where id = v_track_id;
  if v_plays is distinct from 1 then
    raise exception 'ASSERTION B FAILED: plays changed to % by the blocked direct update', v_plays;
  end if;
  raise notice 'assertion B passed: direct plays update rejected, plays still 1';

  -- -- Assertion C: a non-admin status change is still clamped. ------
  update public.tracks set status = 'published' where id = v_draft_id;
  select status into v_status from public.tracks where id = v_draft_id;
  if v_status is distinct from 'draft' then
    raise exception 'ASSERTION C FAILED: draft track status became % — the 013 guard no longer clamps non-admin publishes', v_status;
  end if;
  raise notice 'assertion C passed: non-admin publish attempt clamped back to draft';

  -- -- Cleanup: scratch tracks go (their play_events rows cascade). --
  delete from public.tracks where id in (v_track_id, v_draft_id);
  perform set_config('request.jwt.claims', '', true);
  raise notice 'ALL TASK 1 ASSERTIONS PASSED (A: insert +1 + stays published; B: direct update blocked; C: publish clamp intact)';
end $$;

commit;

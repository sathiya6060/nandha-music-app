-- ============================================================================
-- Nandha Music — 015_fix_plays_trigger.sql (zip-3 Task 1, P0, 30 Nov 2026)
--
-- Play counting is broken for listeners. The chain:
--   client flushPlays (src/lib/cache.js) INSERTs into play_events
--   → 004 trigger increment_track_plays() UPDATEs tracks.plays
--   → 005 trigger forbid_non_admin_plays_change() raises unless
--     is_admin() — and is_admin() reads the caller's JWT claims,
--     which SECURITY DEFINER does NOT change. The exception aborts
--     the whole statement, including the original play_events insert.
--   So no listener play has ever incremented tracks.plays (the live
--   "20 plays" in /admin is the 28 Nov backfill only, run before
--   005 existed).
--
-- FIX (two parts — both needed, see below):
--
--   1. forbid_non_admin_plays_change(): return early when the
--      trigger fires nested (pg_trigger_depth() > 1). A direct
--      client UPDATE fires at depth 1 and is still rejected;
--      the nested UPDATE from the 004 trigger fires at depth 2
--      and passes through. Direct UPDATEs by non-admins stay
--      blocked exactly as before (see supabase/tests/
--      015_fix_plays_trigger.test.sql, assertion B).
--
--   2. tracks_review_guard() (013): the same nested UPDATE was
--      ALSO about to demote the track. The 013 guard clamps the
--      status of ANY non-admin UPDATE on a scheduled/published
--      row back to 'draft' — including the 004 trigger's
--      plays-only UPDATE, which never touches status. Unblocking
--      part 1 without part 2 would make the first counted play
--      silently unpublish the track. So the guard now clamps
--      only when the UPDATE actually changes status or a review
--      column; a plays-only update passes through untouched.
--      The guard's intent is unchanged: a non-admin still cannot
--      change status or review columns (see assertion C).
--
-- IDEMPOTENT: both functions are CREATE OR REPLACE; the triggers
-- themselves (trg_tracks_no_plays_change, tracks_review_guard)
-- already exist and are untouched. search_path stays pinned to
-- public (005's L2 rule). No other migration is edited.
--
-- APPLY: Supabase dashboard → SQL Editor → paste → Run (project
-- nandha-music). Then run supabase/tests/015_fix_plays_trigger.test.sql
-- in the same editor — it must PASS. On a database with only
-- 001–014 applied it FAILS at assertion A (the insert aborts
-- with P0001), which is the pre-fix behaviour.
-- ============================================================================

-- -- Part 1: let the nested 004 trigger update through. ---------------------
create or replace function public.forbid_non_admin_plays_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Nested trigger fire (004's increment_track_plays updating
  -- tracks.plays from a play_events insert): the caller is the
  -- trigger, not a client writing plays directly — let it through.
  if pg_trigger_depth() > 1 then
    return new;
  end if;
  if old.plays is distinct from new.plays and not public.is_admin() then
    raise exception 'tracks.plays may only be changed by an admin';
  end if;
  return new;
end;
$$;

-- -- Part 2: the 013 review guard must not demote a track on a ------------
-- -- plays-only update (the 004 trigger's nested UPDATE). --------------------
create or replace function public.tracks_review_guard()
returns trigger
language plpgsql
as $$
begin
  -- Service role / no JWT (Edge Functions) and admins bypass.
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'draft';
    new.review_status := 'pending';
    new.review_note := null;
    new.reviewed_at := null;
    new.reviewed_by := null;
    return new;
  end if;
  -- UPDATE: review columns are admin-only; a status change by a
  -- non-admin is clamped back to draft. A plays-only update (the
  -- 004 play-count trigger) changes neither status nor any review
  -- column, so it passes through untouched — without this, the
  -- first counted play would silently demote a published track
  -- to draft. The clamp below runs ONLY when the update actually
  -- touches status or a review column.
  if new.status is distinct from old.status
    or new.review_status is distinct from old.review_status
    or new.review_note is distinct from old.review_note
    or new.reviewed_at is distinct from old.reviewed_at
    or new.reviewed_by is distinct from old.reviewed_by
  then
    new.review_status := old.review_status;
    new.review_note := old.review_note;
    new.reviewed_at := old.reviewed_at;
    new.reviewed_by := old.reviewed_by;
    if new.status in ('scheduled', 'published') then
      new.status := 'draft';
    end if;
  end if;
  return new;
end;
$$;

-- Verify (expect: both functions list pg_trigger_depth / the status
-- guard in their definitions; run the test file for the behaviour):
--   select proname from pg_proc
--     where proname in ('forbid_non_admin_plays_change',
--                       'tracks_review_guard');
--   select pg_get_functiondef(oid) from pg_proc
--     where proname = 'forbid_non_admin_plays_change';

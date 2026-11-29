-- ============================================================================
-- Nandha Music — 017_audio_mint_limits.sql (zip-3 Task 3, P0, 30 Nov 2026)
--
-- WHAT THIS ADDS: per-USER rate limiting for full-audio mints, a mint
-- audit log, and a burst-alert view. It replaces the spoofable
-- per-IP in-memory limit that lived in get-audio-url/index.ts
-- (x-forwarded-for is caller-controlled; the in-memory counter also
-- reset on every cold start, so it never actually limited anyone).
--
-- LIMITS (enforced by check_audio_mint_rate(), called by the Edge
-- Function with the service-role client on EVERY mint, before the
-- track gate — so probing random file names burns the caller's
-- budget too):
--   * 60 mints per rolling hour per user: the 61st mint in the hour
--     is rejected (429 rate_limited). Attempts count, not just
--     successes: a rejected mint still increments the bucket.
--   * Above 200 mints in a rolling hour the user is auto-flagged:
--     a row lands in audio_mint_flags and the mint is rejected
--     (429 rate_limited). An admin reviews audio_mint_flags in the
--     dashboard; unflagging is a manual DELETE of the flag row —
--     there is no auto-unflag, because a harvester who trips 200/hr
--     should stay blocked until a human looks.
--   * A burst is >30 DISTINCT tracks in 10 minutes (view
--     audio_mint_burst_alert, below) — that is a harvesting pattern,
--     not listening: a real listener plays one track at a time.
--
-- TABLES (RLS enabled, NO policies — fail-closed; only the
-- service_role client used by the Edge Function can read/write
-- them, and it bypasses RLS):
--   * audio_mints(user_id, minute_bucket, count) — one row per user
--     per minute; the rate function upserts the current minute.
--   * audio_mint_flags(user_id, hour_bucket, mint_count, flagged_at)
--     — one row per user per hour they tripped the 200/hr line.
--   * audio_mint_log(id, user_id, track_id, file_name, minted_at,
--     expires_in_seconds) — one row per SUCCESSFUL mint (the Edge
--     Function inserts after signing; a log failure never breaks
--     playback, it is swallowed server-side — see the function).
--
-- CLEANUP (no pg_cron on the free tier — run these by hand or from
-- an admin job; the tables stay small either way: at most 60 rows
-- per user per hour in audio_mints, one row per mint in the log):
--   delete from public.audio_mints
--     where minute_bucket < now() - interval '2 hours';
--   delete from public.audio_mint_log
--     where minted_at < now() - interval '90 days';
--
-- IDEMPOTENT: CREATE TABLE IF NOT EXISTS + CREATE OR REPLACE on the
-- function and the view. No existing table, column or function is
-- altered. The 128/320 audio columns are untouched — the player
-- always requests the audio128 path now (the 320 option was a
-- placebo: both columns hold the same file on every live track),
-- and the Edge Function's track gate still accepts either column
-- so a legacy row with only a 320 path keeps playing.
--
-- APPLY: Supabase dashboard → SQL Editor → paste → Run (project
-- nandha-music). Then run supabase/tests/017_audio_mints.test.sql
-- in the same editor — it must PASS (it rolls itself back, leaving
-- no rows behind). Then redeploy the get-audio-url Edge Function
-- with the matching index.ts (the function calls
-- check_audio_mint_rate + writes audio_mint_log).
-- ============================================================================

create table if not exists public.audio_mints (
  user_id uuid not null,
  minute_bucket timestamptz not null,
  count integer not null default 1 check (count > 0),
  primary key (user_id, minute_bucket)
);

create table if not exists public.audio_mint_flags (
  user_id uuid not null,
  hour_bucket timestamptz not null,
  mint_count integer not null check (mint_count > 0),
  flagged_at timestamptz not null default now(),
  primary key (user_id, hour_bucket)
);

create table if not exists public.audio_mint_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  track_id uuid,
  file_name text not null,
  minted_at timestamptz not null default now(),
  expires_in_seconds integer not null check (expires_in_seconds > 0)
);

-- The rate function sums by user over the rolling hour; the log is
-- read back by user + recency for the burst view.
create index if not exists audio_mints_minute_bucket_idx
  on public.audio_mints (minute_bucket);
create index if not exists audio_mint_log_user_minted_idx
  on public.audio_mint_log (user_id, minted_at desc);
create index if not exists audio_mint_log_minted_at_idx
  on public.audio_mint_log (minted_at);

alter table public.audio_mints enable row level security;
alter table public.audio_mint_flags enable row level security;
alter table public.audio_mint_log enable row level security;
-- No policies are created on purpose: no client role (anon,
-- authenticated) may read or write these tables directly. The Edge
-- Function uses the service_role key, which bypasses RLS.

-- Per-user mint rate check. Called by get-audio-url with the
-- service-role client BEFORE the track gate, on every mint attempt.
-- Returns one row: (allowed, hour_count, flagged).
--   allowed=false, flagged=false → over 60/hr: 429 rate_limited.
--   allowed=false, flagged=true  → over 200/hr: 429 rate_limited,
--     and the flag row is recorded for admin review.
-- The current attempt is counted FIRST, so the 61st mint in an hour
-- is the first rejected one, and the 201st is the first flagged one.
-- Two concurrent calls can both read hour_count=60 and both allow
-- (the upsert is atomic but the sum is read after) — a one-mint
-- race at the boundary, accepted: the next call blocks.
create or replace function public.check_audio_mint_rate(p_user_id uuid)
returns table (
  allowed boolean,
  hour_count integer,
  flagged boolean
)
language plpgsql
security definer
set search_path = public
as $$
-- 016 lesson: RETURNS TABLE output names collide with table columns
-- in unqualified references — use_column resolves every ambiguous
-- name to the table column (the OUT variables are only written via
-- the RETURN QUERY lists below, never read by name).
#variable_conflict use_column
declare
  v_bucket timestamptz := date_trunc('minute', now());
  v_hour_count integer;
begin
  if p_user_id is null then
    raise exception 'user_required';
  end if;

  insert into public.audio_mints (user_id, minute_bucket, count)
  values (p_user_id, v_bucket, 1)
  on conflict (user_id, minute_bucket)
  do update set count = public.audio_mints.count + 1;

  select coalesce(sum(m.count), 0)::integer into v_hour_count
    from public.audio_mints m
    where m.user_id = p_user_id
      and m.minute_bucket >= date_trunc('minute', now() - interval '1 hour');

  if v_hour_count > 200 then
    insert into public.audio_mint_flags (user_id, hour_bucket, mint_count)
    values (p_user_id, date_trunc('hour', now()), v_hour_count)
    on conflict (user_id, hour_bucket)
    do update set mint_count = excluded.mint_count;
    return query select false, v_hour_count, true;
  elsif v_hour_count > 60 then
    return query select false, v_hour_count, false;
  else
    return query select true, v_hour_count, false;
  end if;
end;
$$;

-- Only the service_role client (the Edge Function) may call the
-- rate function. No grant to anon/authenticated: a client must never
-- be able to burn its own budget check or probe another user's count.
revoke execute on function public.check_audio_mint_rate(uuid) from public;
grant execute on function public.check_audio_mint_rate(uuid) to service_role;

-- Burst alert: users who minted >30 DISTINCT tracks in the last 10
-- minutes. No alerting service is built (out of scope) — an admin
-- runs this view (or the query below) in the SQL Editor when
-- reviewing audio_mint_flags, and treats a row here as a harvester
-- to block by hand. The view itself grants nothing: it is only
-- readable by roles with direct DB access (service_role / postgres).
create or replace view public.audio_mint_burst_alert as
select
  user_id,
  count(distinct track_id) as distinct_tracks,
  count(*) as mints,
  min(minted_at) as first_mint_at,
  max(minted_at) as last_mint_at
from public.audio_mint_log
where minted_at >= now() - interval '10 minutes'
  and track_id is not null
group by user_id
having count(distinct track_id) > 30;

-- The same check as a runnable query (for the admin runbook):
--   select user_id, count(distinct track_id) as distinct_tracks,
--          count(*) as mints
--     from public.audio_mint_log
--    where minted_at >= now() - interval '10 minutes'
--      and track_id is not null
--    group by user_id having count(distinct track_id) > 30;

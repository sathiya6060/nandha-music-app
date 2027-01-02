-- ============================================================================
-- Nandha Music — 041_blocked_write_rpcs.sql (2 Jan 2027)
--
-- Blocked users must not write through the API. Audit of the final
-- state produced by migrations 001-039 found most of this already
-- in place, and two write paths still open:
--
--   Already covered (verified, not re-created here):
--   * public.is_blocked() helper — migration 007, EXECUTE granted
--     to authenticated (007) and anon (019).
--   * Every RLS write policy (INSERT / UPDATE / DELETE / ALL on
--     public tables and storage.objects, 43 policies) carries
--     `and not public.is_blocked()` — migration 018, kept by
--     022 / 028 / 029 / 034. That includes liked_tracks,
--     followed_artists, playlists, playlist_tracks and
--     recent_searches.
--   * play_events: direct INSERT revoked and its insert policy
--     dropped (023); plays enter only through record_play() /
--     record_plays(), and record_play() rejects blocked callers
--     (023, kept by 032).
--   * admin_set_user() / admin_list_users() reject blocked
--     callers (018, kept by 020).
--
--   Open until this migration (SECURITY DEFINER bypasses RLS, so
--   the policy guard never applied to these two RPCs):
--   * log_admin_action() (012) checked is_admin() only — a
--     blocked admin could still write admin_audit_log rows.
--   * record_search_miss() (031) had no caller check — a blocked
--     signed-in user could still write search_misses rows.
--     Anonymous calls stay allowed: guest search misses are
--     product analytics with no identity to block (031), and the
--     existing length / dedupe / flood caps still apply.
--
-- This migration re-asserts the helper and its grants, adds the
-- blocked check to the two RPCs (bodies otherwise verbatim from
-- 012 / 031), then verifies the whole gate and raises if any
-- write policy is unguarded, so a database that drifted from the
-- migration history fails loudly instead of silently.
--
-- Regression gate: src/lib/__tests__/blockedWriteGate.test.js
-- replays every migration and asserts this final state in CI;
-- supabase/tests/041_blocked_write_rpcs.test.sql proves the RPC
-- behaviour against a real Postgres.
--
-- IDEMPOTENT: create or replace + grants are safe to re-run.
-- APPLY: Supabase dashboard SQL Editor, after 039. Then run the
-- SQL test above in the same editor — it must PASS. Live check
-- after applying: as a blocked user, a PostgREST insert into
-- liked_tracks and a record_search_miss call must write nothing.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Helper, re-asserted verbatim from 007 with the 019 grant.
--    No profiles row (or no signed-in caller) = not blocked.
-- ---------------------------------------------------------------------------
create or replace function public.is_blocked()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and blocked = true
  );
$$;

revoke execute on function public.is_blocked() from public;
grant execute on function public.is_blocked() to authenticated;
grant execute on function public.is_blocked() to anon;

-- ---------------------------------------------------------------------------
-- 2. log_admin_action(): 012 body verbatim, plus the blocked
--    check the other admin RPCs got in 018. A blocked admin may
--    not write audit rows; recovery is the SQL Editor, same as
--    admin_set_user().
-- ---------------------------------------------------------------------------
create or replace function public.log_admin_action(
  p_action text,
  p_entity text,
  p_entity_id text default null,
  p_details jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _actor_id uuid;
  _actor_email text;
  _id uuid;
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  if public.is_blocked() then
    raise exception 'blocked' using errcode = '42501';
  end if;
  _actor_id := auth.uid();
  if _actor_id is null then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  select email into _actor_email from auth.users where id = _actor_id;
  insert into public.admin_audit_log
    (actor_id, actor_email, action, entity, entity_id, details)
  values (_actor_id, _actor_email, p_action, p_entity, p_entity_id, coalesce(p_details, '{}'::jsonb))
  returning id into _id;
  return _id;
end;
$$;

revoke execute on function public.log_admin_action(text, text, text, jsonb) from public;
grant execute on function public.log_admin_action(text, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. record_search_miss(): 031 body verbatim, plus a silent
--    return for a blocked signed-in caller. Silent, not an
--    error: the client call is best-effort and must never throw
--    into the search flow (031). Anonymous guests are unchanged.
-- ---------------------------------------------------------------------------
create or replace function public.record_search_miss(p_query text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_query text := lower(btrim(regexp_replace(coalesce(p_query, ''), '\s+', ' ', 'g')));
begin
  if auth.uid() is not null and public.is_blocked() then
    return;
  end if;
  if char_length(v_query) < 1 or char_length(v_query) > 100 then
    return;
  end if;
  if exists (
    select 1 from public.search_misses m
    where m.query = v_query
      and m.created_at > now() - interval '60 seconds'
  ) then
    return;
  end if;
  if (
    select count(*) from public.search_misses m
    where m.created_at > now() - interval '60 seconds'
  ) >= 300 then
    return;
  end if;
  insert into public.search_misses (query) values (v_query);
end;
$$;

revoke all on function public.record_search_miss(text) from public;
grant execute on function public.record_search_miss(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Verify the whole gate against the live catalog. Raises (and
--    rolls this migration back) if the database does not match
--    the state the migration history promises.
-- ---------------------------------------------------------------------------
do $$
declare
  _unguarded text;
begin
  select string_agg(
           schemaname || '.' || tablename || ' :: ' || policyname,
           ', ' order by schemaname, tablename, policyname)
    into _unguarded
    from pg_policies
   where cmd <> 'SELECT'
     and coalesce(qual, '') || ' // ' || coalesce(with_check, '')
         not like '%is_blocked()%';
  if _unguarded is not null then
    raise exception '041: write policies without is_blocked(): %', _unguarded;
  end if;

  if exists (
    select 1 from pg_policies
     where schemaname = 'public' and tablename = 'play_events'
       and cmd <> 'SELECT'
  ) then
    raise exception '041: play_events must have no direct write policy (023)';
  end if;
  if has_table_privilege('authenticated', 'public.play_events', 'insert')
     or has_table_privilege('anon', 'public.play_events', 'insert') then
    raise exception '041: play_events INSERT must stay revoked from anon/authenticated (023)';
  end if;
end $$;

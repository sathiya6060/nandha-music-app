-- ============================================================================
-- 023: P0 — (A) TEST tracks can never be public, (B) server-side play counting.
--
-- A. A track whose slug/title looks like a test fixture cannot be 'published'
--    or 'scheduled' (trigger, applies to admins too) and any already-public
--    test track is moved back to 'draft' by this migration.
-- B. Clients can no longer INSERT into play_events. They call
--    record_play(track) which: requires a signed-in, non-blocked user, only
--    counts published tracks whose release date/time has arrived, counts at
--    most one play per user+track per 120 s and at most 500 plays per user
--    per day. The existing 004/015 trigger still increments tracks.plays.
-- Apply AFTER 022. Verify with supabase/tests/023_p0_catalog_hygiene_and_server_plays.test.sql
-- ============================================================================

-- ---- A. test-track guard ----------------------------------------------------
create or replace function public.is_test_track(p_slug text, p_title_en text, p_title_ta text)
returns boolean
language sql
immutable
as $$
  select coalesce(p_slug, '')     ~* '(^|[^a-z0-9])test([^a-z0-9]|$)'
      or coalesce(p_title_en, '') ~* '(^|[^a-z0-9])test([^a-z0-9]|$)'
      or coalesce(p_title_ta, '') ~* '(^|[^a-z0-9])test([^a-z0-9]|$)';
$$;

create or replace function public.forbid_public_test_tracks()
returns trigger
language plpgsql
as $$
begin
  if new.status in ('published', 'scheduled')
     and public.is_test_track(new.slug, new.title_en, new.title_ta) then
    raise exception 'test tracks cannot be published or scheduled (slug=%)', new.slug
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_forbid_public_test_tracks on public.tracks;
create trigger trg_forbid_public_test_tracks
  before insert or update of status, slug, title_en, title_ta on public.tracks
  for each row execute function public.forbid_public_test_tracks();

-- One-time cleanup (migration runs as postgres: review guards are bypassed).
update public.tracks
   set status = 'draft'
 where status in ('published', 'scheduled')
   and public.is_test_track(slug, title_en, title_ta);

-- ---- B. server-side plays ---------------------------------------------------
create or replace function public.record_play(p_track uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  -- SECURITY DEFINER bypasses RLS, so the blocked-user gate (018) must
  -- be enforced here explicitly.
  if public.is_blocked() then
    return false;
  end if;
  if not exists (
    select 1
      from public.tracks
     where id = p_track
       and status = 'published'
       and (release_date is null
            or release_date <= (now() at time zone 'utc')::date)
       and (scheduled_at is null or scheduled_at <= now())
  ) then
    return false;
  end if;
  -- Serialise per user so two concurrent calls cannot both pass the
  -- dedupe / daily-cap checks below.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 23));
  -- dedupe: same user + track within 120 s
  if exists (
    select 1 from public.play_events
     where user_id = v_uid and track_id = p_track
       and played_at > now() - interval '120 seconds'
  ) then
    return false;
  end if;
  -- daily cap per user
  if (select count(*) from public.play_events
       where user_id = v_uid and played_at > now() - interval '1 day') >= 500 then
    return false;
  end if;
  insert into public.play_events (track_id, user_id, count) values (p_track, v_uid, 1);
  return true;
end;
$$;

-- Batch entry point used by the client flush: [{"track_id": "<uuid>"}, ...]
-- (max 50 entries per call). Returns how many plays were actually counted.
create or replace function public.record_plays(p_plays jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_n integer := 0;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if jsonb_typeof(p_plays) is distinct from 'array' or jsonb_array_length(p_plays) > 50 then
    raise exception 'p_plays must be an array of at most 50 entries';
  end if;
  for v_item in select * from jsonb_array_elements(p_plays) loop
    -- A malformed entry is skipped, never allowed to abort the batch
    -- (the client would retry the same poisoned batch forever).
    if jsonb_typeof(v_item) = 'object'
       and (v_item ->> 'track_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      if public.record_play((v_item ->> 'track_id')::uuid) then
        v_n := v_n + 1;
      end if;
    end if;
  end loop;
  return v_n;
end;
$$;

revoke all on function public.record_plays(jsonb) from public, anon;
grant execute on function public.record_plays(jsonb) to authenticated;

create index if not exists idx_play_events_user_played
  on public.play_events (user_id, played_at desc);

revoke all on function public.record_play(uuid) from public, anon;
grant execute on function public.record_play(uuid) to authenticated;

-- Direct inserts are closed: plays only enter through record_play().
revoke insert on public.play_events from authenticated, anon;
drop policy if exists "play_events: authenticated insert" on public.play_events;

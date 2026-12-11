-- ============================================================================
-- 032_release_date_ist.sql (10 Dec 2026) — P2-21 follow-up
-- record_play (023) compared release_date with the UTC date, while the
-- app and get-audio-url use the India (IST) date. Between 00:00 and
-- 05:30 IST on release day the song was playable but plays were not
-- counted. Same function body, IST date. IDEMPOTENT; safe any time.
-- ============================================================================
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
            or release_date <= (now() at time zone 'Asia/Kolkata')::date)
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
revoke all on function public.record_play(uuid) from public, anon;
grant execute on function public.record_play(uuid) to authenticated;

-- 037: anti-scraping caps on the audio mint (free, no new service).
-- record_audio_mint (027) keeps its 60/hr total + >200/hr flag and now also
-- refuses a NEW distinct track once the user minted 40 distinct tracks in
-- the last hour or 150 in the last 24 hours. A real listener plays ~15-20
-- songs an hour; walking the catalogue to download it trips this fast.
-- IDEMPOTENT (create or replace). APPLY after 036.
create or replace function public.record_audio_mint(
  p_user_id uuid,
  p_track_id uuid,
  p_file_name text,
  p_expires_in_seconds integer
)
returns table (allowed boolean, hour_count integer, flagged boolean, deduped boolean)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_count integer;
  v_seen_1h boolean;
  v_distinct_1h integer;
  v_seen_24h boolean;
  v_distinct_24h integer;
begin
  if p_user_id is null then
    raise exception 'user_required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 25));
  select coalesce(sum(m.count), 0)::integer into v_count
    from public.audio_mints m
    where m.user_id = p_user_id
      and m.minute_bucket >= date_trunc('minute', now() - interval '1 hour');
  if exists (
    select 1 from public.audio_mint_log l
    where l.user_id = p_user_id and l.track_id = p_track_id
      and l.minted_at >= now() - interval '60 seconds'
  ) then
    return query select true, v_count, false, true;
    return;
  end if;
  -- Anti-scraping (036): a listener plays a handful of songs an hour; a
  -- scraper walks the catalogue. Cap DISTINCT tracks minted per hour and
  -- per day. Replays of an already-minted track are not "new" and stay
  -- governed by the 60/hr total above. Refused attempts are counted so
  -- hammering still reaches the >200/hr flag.
  select exists (select 1 from public.audio_mint_log l
           where l.user_id = p_user_id and l.track_id = p_track_id
             and l.minted_at >= now() - interval '1 hour'),
         (select count(distinct l.track_id) from public.audio_mint_log l
           where l.user_id = p_user_id and l.minted_at >= now() - interval '1 hour'),
         exists (select 1 from public.audio_mint_log l
           where l.user_id = p_user_id and l.track_id = p_track_id
             and l.minted_at >= now() - interval '24 hours'),
         (select count(distinct l.track_id) from public.audio_mint_log l
           where l.user_id = p_user_id and l.minted_at >= now() - interval '24 hours')
    into v_seen_1h, v_distinct_1h, v_seen_24h, v_distinct_24h;
  if (not v_seen_1h and v_distinct_1h >= 40) or (not v_seen_24h and v_distinct_24h >= 150) then
    insert into public.audio_mints (user_id, minute_bucket, count)
    values (p_user_id, date_trunc('minute', now()), 1)
    on conflict (user_id, minute_bucket)
    do update set count = public.audio_mints.count + 1;
    return query select false, v_count, false, false;
    return;
  end if;
  if v_count >= 60 then
    if v_count >= 200 then
      insert into public.audio_mint_flags (user_id, hour_bucket, mint_count)
      values (p_user_id, date_trunc('hour', now()), v_count)
      on conflict (user_id, hour_bucket) do update set mint_count = excluded.mint_count;
    end if;
    -- count refused attempts too, so hammering reaches the flag
    insert into public.audio_mints (user_id, minute_bucket, count)
    values (p_user_id, date_trunc('minute', now()), 1)
    on conflict (user_id, minute_bucket)
    do update set count = public.audio_mints.count + 1;
    return query select false, v_count, v_count >= 200, false;
    return;
  end if;
  insert into public.audio_mints (user_id, minute_bucket, count)
  values (p_user_id, date_trunc('minute', now()), 1)
  on conflict (user_id, minute_bucket)
  do update set count = public.audio_mints.count + 1;
  insert into public.audio_mint_log (user_id, track_id, file_name, expires_in_seconds)
  values (p_user_id, p_track_id, p_file_name, p_expires_in_seconds);
  return query select true, v_count + 1, false, false;
end;
$$;
revoke execute on function public.record_audio_mint(uuid, uuid, text, integer) from public;
grant execute on function public.record_audio_mint(uuid, uuid, text, integer) to service_role;

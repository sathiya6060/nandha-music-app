-- 025: mint limit counts SUCCESSFUL mints only; same-track repeat
-- within 60 s deduped (skip/prefetch/retry no longer burn the
-- 60/hr budget or 429 a real listener). record_audio_mint is
-- called by get-audio-url only after a signed URL exists; over
-- cap it withholds the URL and counts nothing. It also writes
-- the audio_mint_log audit row (deduped repeats write none).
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
begin
  if p_user_id is null then
    raise exception 'user_required';
  end if;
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
  if v_count >= 60 then
    return query select false, v_count, false, false;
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

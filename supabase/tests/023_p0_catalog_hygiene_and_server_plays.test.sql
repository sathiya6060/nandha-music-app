-- 023 test. Run in Supabase SQL Editor AFTER applying 023. One transaction, rolled back.
-- The caller must be a REAL auth.users row: play_events.user_id and
-- profiles.id both reference auth.users(id), so a random UUID fails FK checks.
begin;
do $$
declare
  v_artist uuid;
  v_t uuid;
  v_u uuid;
  v_email text;
  v_profile_existed boolean;
  v_ok boolean;
  v_n int;
begin
  -- 0. functions exist
  assert to_regprocedure('public.record_play(uuid)') is not null, '023 not applied';
  assert to_regprocedure('public.record_plays(jsonb)') is not null, '023 batch RPC not applied';

  -- A. a test track cannot be published
  select id into v_artist from public.artists limit 1;
  assert v_artist is not null, 'need at least one artist row';
  begin
    insert into public.tracks (slug, title_en, artist_id, duration_sec, status)
    values ('test-song-023', 'TEST Song', v_artist, 100, 'published');
    raise exception 'FAIL: test track was published';
  exception when check_violation then null; end;
  -- ...but a real track can
  insert into public.tracks (slug, title_en, artist_id, duration_sec, status)
  values ('contest-winner-023', 'Contest Winner', v_artist, 100, 'published') returning id into v_t;

  -- Pick a real, non-blocked auth user who is below the daily cap. All rows
  -- written below are rolled back with the outer transaction.
  select u.id, u.email
    into v_u, v_email
    from auth.users u
    left join public.profiles p on p.id = u.id
   where coalesce(p.blocked, false) = false
     and (select count(*)
            from public.play_events pe
           where pe.user_id = u.id
             and pe.played_at > now() - interval '1 day') < 499
   order by u.created_at
   limit 1;
  assert v_u is not null, 'need a real non-blocked auth user below the daily play cap';
  select exists (select 1 from public.profiles where id = v_u)
    into v_profile_existed;

  -- B. record_play: needs login
  perform set_config('request.jwt.claims', '', true);
  begin
    perform public.record_play(v_t);
    raise exception 'FAIL: guest record_play allowed';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  v_ok := public.record_play(v_t);
  assert v_ok, 'first play must count';
  v_ok := public.record_play(v_t);
  assert not v_ok, 'second play within 120 s must be deduped';
  select plays into v_n from public.tracks where id = v_t;
  assert v_n = 1, 'tracks.plays must be 1, got ' || v_n;

  -- Move the counted play outside the dedupe window so the guards below are
  -- tested on their own, not masked by dedupe.
  update public.play_events
     set played_at = now() - interval '3 minutes'
   where track_id = v_t and user_id = v_u;

  -- Future release date/time never counts, even if status is published.
  -- IST day (migration 032 gate). A UTC date here fails every day after 18:30 UTC.
  update public.tracks
     set release_date = (now() at time zone 'Asia/Kolkata')::date + 1
   where id = v_t;
  assert not public.record_play(v_t), 'future release_date must not count';
  update public.tracks
     set release_date = null,
         scheduled_at = now() + interval '1 day'
   where id = v_t;
  assert not public.record_play(v_t), 'future scheduled_at must not count';
  update public.tracks set scheduled_at = null where id = v_t;

  -- Blocked users never count.
  if v_profile_existed then
    update public.profiles set blocked = true where id = v_u;
  else
    insert into public.profiles (id, email, blocked)
    values (v_u, coalesce(v_email, 'sql-test@example.invalid'), true);
  end if;
  assert not public.record_play(v_t), 'blocked user must not count';
  if v_profile_existed then
    update public.profiles set blocked = false where id = v_u;
  else
    delete from public.profiles where id = v_u;
  end if;

  -- Malformed batch entries are skipped, not fatal to the whole flush.
  v_n := public.record_plays(jsonb_build_array(
    jsonb_build_object('track_id', 'not-a-uuid'),
    jsonb_build_object('track_id', v_t)
  ));
  assert v_n = 1, 'record_plays must skip malformed ids and count the valid play, got ' || v_n;

  -- daily cap: 500 old-enough rows already present -> refused
  delete from public.play_events where track_id = v_t and user_id = v_u;
  insert into public.play_events (track_id, user_id, count, played_at)
  select v_t, v_u, 1, now() - interval '3 minutes' from generate_series(1, 500);
  assert not public.record_play(v_t), 'daily cap must stop plays at 500';

  -- record_plays: malformed entries are skipped, never abort the batch
  v_n := public.record_plays(jsonb_build_array(
    jsonb_build_object('track_id', 'not-a-uuid'),
    jsonb_build_object('track_id', null),
    to_jsonb('junk'::text)));
  assert v_n = 0, 'malformed entries must be skipped, got ' || v_n;

  -- direct INSERT is closed for authenticated
  assert not has_table_privilege('authenticated', 'public.play_events', 'insert'),
    'authenticated must not have INSERT on play_events';

  -- unpublished tracks never count (clear cap rows so this is isolated)
  delete from public.play_events where track_id = v_t and user_id = v_u;
  update public.tracks set status = 'draft' where id = v_t;
  assert not public.record_play(v_t), 'draft track must not count';

  raise notice '023 OK';
  raise exception 'rollback' using errcode = 'P0002';  -- always roll back
exception when sqlstate 'P0002' then null;
end $$;
rollback;

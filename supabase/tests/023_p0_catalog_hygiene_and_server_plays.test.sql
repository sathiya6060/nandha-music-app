-- 023 test. Run in Supabase SQL Editor AFTER applying 023. One transaction, rolled back.
begin;
do $$
declare
  v_artist uuid; v_t uuid; v_u uuid := gen_random_uuid(); v_ok boolean; v_n int;
begin
  -- 0. functions exist
  assert to_regprocedure('public.record_play(uuid)') is not null, '023 not applied';

  insert into auth.users (id, email) values (v_u, v_u || '@test.invalid');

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

  -- B. record_play: needs login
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

  -- daily cap: 500 old-enough rows already present -> refused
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

  -- unpublished tracks never count
  update public.tracks set status = 'draft' where id = v_t;
  assert not public.record_play(v_t), 'draft track must not count';

  raise notice '023 OK';
  raise exception 'rollback' using errcode = 'P0002';  -- always roll back
exception when sqlstate 'P0002' then null;
end $$;
rollback;

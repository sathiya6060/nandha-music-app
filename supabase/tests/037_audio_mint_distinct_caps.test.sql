-- 037: distinct-track caps on record_audio_mint. Rolls back.
begin;
do $$
declare
  v_u uuid := gen_random_uuid();
  v_known uuid := gen_random_uuid();
  r record;
  i integer;
begin
  -- 40 distinct tracks minted over the last 30 minutes (one is v_known).
  insert into public.audio_mint_log (user_id, track_id, file_name, expires_in_seconds, minted_at)
  values (v_u, v_known, 'k.mp3', 60, now() - interval '30 minutes');
  for i in 1..39 loop
    insert into public.audio_mint_log (user_id, track_id, file_name, expires_in_seconds, minted_at)
    values (v_u, gen_random_uuid(), 'x.mp3', 60, now() - interval '30 minutes');
  end loop;
  select * into r from public.record_audio_mint(v_u, gen_random_uuid(), 'new.mp3', 60);
  if r.allowed then raise exception 'A FAILED: 41st distinct track in an hour was allowed'; end if;
  -- A replay of an already-minted track is still allowed (60/hr total applies).
  select * into r from public.record_audio_mint(v_u, v_known, 'k.mp3', 60);
  if not r.allowed then raise exception 'B FAILED: replay of a known track refused %', r; end if;
  -- Another user is unaffected.
  select * into r from public.record_audio_mint(gen_random_uuid(), gen_random_uuid(), 'n.mp3', 60);
  if not r.allowed then raise exception 'C FAILED: unrelated user refused'; end if;
  -- 24h cap: 150 distinct tracks spread over the previous 20 hours.
  insert into public.audio_mint_log (user_id, track_id, file_name, expires_in_seconds, minted_at)
  select v_u, gen_random_uuid(), 'd.mp3', 60, now() - interval '20 hours'
    from generate_series(1, 150);
  delete from public.audio_mint_log where user_id = v_u and minted_at >= now() - interval '2 hours';
  select * into r from public.record_audio_mint(v_u, gen_random_uuid(), 'new2.mp3', 60);
  if r.allowed then raise exception 'D FAILED: 151st distinct track in 24h was allowed'; end if;
  raise notice '037 assertions passed';
end $$;
rollback;

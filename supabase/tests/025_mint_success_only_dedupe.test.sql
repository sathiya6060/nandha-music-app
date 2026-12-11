-- 025: successful-only counting + same-track 60s dedupe. Rolls back.
begin;
do $$
declare
  v_u uuid := gen_random_uuid();
  v_t1 uuid := gen_random_uuid();
  v_t2 uuid := gen_random_uuid();
  r record;
  v_n integer;
begin
  select * into r from public.record_audio_mint(v_u, v_t1, 'a.mp3', 60);
  if not r.allowed or r.hour_count <> 1 or r.deduped then
    raise exception 'A FAILED: first mint %', r;
  end if;
  select * into r from public.record_audio_mint(v_u, v_t1, 'a.mp3', 60);
  if not r.allowed or r.hour_count <> 1 or not r.deduped then
    raise exception 'B FAILED: same-track repeat not deduped %', r;
  end if;
  select count(*) into v_n from public.audio_mint_log where user_id = v_u;
  if v_n <> 1 then raise exception 'B FAILED: dedupe wrote log row'; end if;
  select * into r from public.record_audio_mint(v_u, v_t2, 'b.mp3', 60);
  if not r.allowed or r.hour_count <> 2 or r.deduped then
    raise exception 'C FAILED: different track %', r;
  end if;
  -- Fill to cap, then next distinct mint rejected. Since 027 refused
  -- attempts ARE counted (so hammering reaches the >200/hr flag).
  insert into public.audio_mints (user_id, minute_bucket, count)
  values (v_u, date_trunc('minute', now()), 58)
  on conflict (user_id, minute_bucket)
  do update set count = public.audio_mints.count + 58;
  select * into r from public.record_audio_mint(v_u, gen_random_uuid(), 'c.mp3', 60);
  if r.allowed or r.hour_count <> 60 then
    raise exception 'D FAILED: over-cap mint %', r;
  end if;
  select coalesce(sum(count),0) into v_n from public.audio_mints where user_id = v_u;
  if v_n <> 61 then raise exception 'D FAILED: rejected mint not counted for flag (%)', v_n; end if;
  raise notice '025 assertions passed';
end $$;
rollback;

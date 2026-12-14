-- 038: audio_keys is service_role-only; key format enforced; cascades.
begin;
do $$
declare
  v_artist uuid;
  v_track uuid;
  v_n integer;
begin
  if has_table_privilege('anon', 'public.audio_keys', 'select')
     or has_table_privilege('authenticated', 'public.audio_keys', 'select')
     or has_table_privilege('authenticated', 'public.audio_keys', 'insert') then
    raise exception 'A FAILED: a client role can reach audio_keys';
  end if;
  if not (has_table_privilege('service_role', 'public.audio_keys', 'select')
          and has_table_privilege('service_role', 'public.audio_keys', 'insert')) then
    raise exception 'B FAILED: service_role cannot use audio_keys';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.audio_keys'::regclass) then
    raise exception 'C FAILED: RLS is off on audio_keys';
  end if;
  select id into v_track from public.tracks limit 1;
  if v_track is null then
    raise notice '037: no seed track, skipping row-level checks';
    return;
  end if;
  begin
    insert into public.audio_keys (track_id, key_hex) values (v_track, 'not-hex');
    raise exception 'D FAILED: bad key accepted';
  exception when check_violation then null;
  end;
  insert into public.audio_keys (track_id, key_hex)
  values (v_track, '00112233445566778899aabbccddeeff');
  delete from public.tracks where id = v_track;
  select count(*) into v_n from public.audio_keys where track_id = v_track;
  if v_n <> 0 then raise exception 'E FAILED: key not cascaded on track delete'; end if;
  raise notice '037 assertions passed';
end $$;
rollback;

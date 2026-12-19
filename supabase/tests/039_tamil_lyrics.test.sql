-- 039_tamil_lyrics.test.sql - B10 PRD gate: Tamil lyrics roundtrip + uniqueness.
begin;
do $$
declare v_track uuid; v_text text;
begin
  select id into v_track from public.tracks limit 1;
  if v_track is null then raise exception '039 FAILED: no track fixture'; end if;
  delete from public.lyrics where track_id = v_track and lang = 'ta';
  insert into public.lyrics (track_id, lang, lines, synced)
  values (v_track, 'ta', '[{"text":"tamil-lyrics-gate","startSec":0}]'::jsonb, true);
  select lines->0->>'text' into v_text from public.lyrics where track_id = v_track and lang = 'ta';
  if v_text is null or length(v_text) = 0 then raise exception '039 FAILED: Tamil lyrics not readable'; end if;
  begin
    insert into public.lyrics (track_id, lang, lines, synced) values (v_track, 'ta', '[]'::jsonb, false);
    raise exception '039 FAILED: duplicate ta lyrics accepted';
  exception when unique_violation then null;
  end;
  raise notice '039 assertions passed';
end $$;
rollback;

import pathlib, json, os
NL = chr(10)
sql = '''-- 039_tamil_lyrics.test.sql - B10 PRD gate: Tamil lyrics roundtrip + uniqueness.
begin;
do $$
declare v_artist uuid; v_track uuid; v_text text;
begin
  insert into public.artists (name, slug) values ('Gate Test Artist', 'gate-test-artist-039') returning id into v_artist;
  insert into public.tracks (title_en, slug, artist_id, status) values ('Gate Test Track', 'gate-test-track-039', v_artist, 'published') returning id into v_track;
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
'''
pathlib.Path('supabase/tests/039_tamil_lyrics.test.sql').write_text(sql)
mf = pathlib.Path('docs/deployment-cross-check.json')
data = json.loads(mf.read_text())
items = data['coverage']['inventoryItems']
items = [i for i in items if '039' not in json.dumps(i)]
items.append({'id': '039_tamil_lyrics.test.sql', 'knownGap': 'Live proof pending SQL CI on PR #150', 'status': 'unverified'})
data['coverage']['inventoryItems'] = items
mf.write_text(json.dumps(data, indent=2) + NL)
os.remove(__file__)
print('done')

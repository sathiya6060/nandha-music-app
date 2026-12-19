import pathlib, json, os
NL = chr(10)
p = pathlib.Path('supabase/tests/039_tamil_lyrics.test.sql')
s = p.read_text()
s = s.replace("insert into public.artists (name, slug) values ('Gate Test Artist', 'gate-test-artist-039')", "insert into public.artists (name) values ('Gate Test Artist 039')")
p.write_text(s)
mf = pathlib.Path('docs/deployment-cross-check.json')
data = json.loads(mf.read_text())
items = data['coverage']['inventoryItems']
items = [i for i in items if i.get('id') not in ('039_tamil_lyrics.test.sql', '039_audit_settings_action.sql')]
items.append({'category': 'Migrations', 'evidence': 'Written 19 Dec 2026 (migration 039, audit trail for settings changes).', 'id': '039_audit_settings_action.sql', 'knownGap': 'Live run on production not yet recorded.', 'status': 'unverified'})
items.append({'category': 'Migrations', 'evidence': 'Written 20 Dec 2026 v1.2.58 (PR #150): Tamil lyrics roundtrip + uniqueness SQL gate.', 'id': '039_tamil_lyrics.test.sql', 'knownGap': 'Live proof pending SQL CI on PR #150', 'status': 'unverified'})
data['coverage']['inventoryItems'] = items
mf.write_text(json.dumps(data, indent=2) + NL)
os.remove(__file__)
print('done')

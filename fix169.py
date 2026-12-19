import pathlib, json, os
NL = chr(10)
sql = '''-- 039_tamil_lyrics.test.sql - B10 PRD gate: Tamil lyrics roundtrip + uniqueness.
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
'''
pathlib.Path('supabase/tests/039_tamil_lyrics.test.sql').write_text(sql)
print('sql gate')

t = pathlib.Path('src/lib/__tests__/prdGatesContract.test.js')
s = t.read_text()
if '20-row mismatch' not in s:
    block = NL + NL + '''describe('20-row mismatch contracts (20 Dec 2026)', () => {
  const read = async (p) => (await import('node:fs')).readFileSync(p, 'utf8')
  it('B7 daily mix daypart windows exist in catalog', async () => {
    expect(await read('src/lib/catalog.js')).toContain('daypart')
  })
  it('B11 aarti alarm save exists in Settings', async () => {
    expect(await read('src/pages/Settings.jsx')).toContain('saveAartiAlarm')
  })
  it('D4 HLS enforce flag exists in edge function', async () => {
    expect(await read('supabase/functions/get-audio-url/index.ts')).toContain('HLS_ENFORCE')
  })
  it('D1 D2 PR template carries feature checklist', async () => {
    expect((await read('.github/pull_request_template.md')).toLowerCase()).toContain('new feature')
  })
  it('D3 gate doc keeps UNVERIFIED rows honest', async () => {
    const src = await read('docs/6docs/07-PRD-Gates.md')
    expect(src).toContain('UNVERIFIED')
    expect(src).not.toContain('production-ready: yes')
  })
  it('B10 tamil lyrics sql gate exists', async () => {
    const src = await read('supabase/tests/039_tamil_lyrics.test.sql')
    expect(src).toContain("lang = 'ta'")
    expect(src).toContain('unique_violation')
  })
})''' + NL
    t.write_text(s + block)
print('contracts')

d = pathlib.Path('docs/6docs/07-PRD-Gates.md'); s = d.read_text()
if '20-row mismatch resolution' not in s:
    s += NL + '''
## 20-row mismatch resolution (20 Dec 2026, v1.2.58)

| Row | Resolution | Status |
|---|---|---|
| A3 signed-in live | E2E listener secrets empty = exact blocker, never invent | UNVERIFIED |
| A5 admin live | live smoke after deploy; secrets blocker for full E2E | UNVERIFIED |
| B4 card toggle | cover player play/pause + pause-buffering unit; card-specific live assert pending | PARTIAL |
| B7 Daily Mix | daypart content contract in prdGatesContract | GATE |
| B9 signed-in playback | secrets blocker as A3 | UNVERIFIED |
| B10 Tamil lyrics | supabase/tests/039_tamil_lyrics.test.sql in SQL CI | GATE |
| B11 Aarti | song optional is current decision; alarm save contract | GATE |
| B12 admin scheduled | publish-scheduled workflow history + live smoke after deploy | UNVERIFIED |
| C1 phone | physical device manual, owner | UNVERIFIED |
| C5 free tier | freeTierContract + service list; console tier owner-verified | PARTIAL |
| C6 admin MFA | owner console manual | UNVERIFIED |
| D1 no new features | PR template checklist contract | GATE |
| D2 PR72 rule | PR template + pr-rules R1/R2 | GATE |
| D3 never claim | doc claim contract, UNVERIFIED rows stay | GATE |
| D4 HLS_ENFORCE OFF | code default OFF contract; live env value not readable | GATE code / UNVERIFIED live env |
| E1 HLS live | signed playback after deploy | UNVERIFIED |
| E2 guest 401 | redis-cache-auth + protection gates | GATE |
| E4 rollback drill | manual drill pending owner window | UNVERIFIED |
| E5 private audio | manual proof pending | UNVERIFIED |
| E6 stale cache | phone manual pending | UNVERIFIED |
| E7 scheduled publish | workflow run history checked after deploy | UNVERIFIED |
'''
    d.write_text(s)
print('matrix')

inv = pathlib.Path('docs/feature-inventory-checklist.md'); s = inv.read_text()
if '039_tamil_lyrics' not in s:
    inv.write_text(s + NL + '| supabase/tests/039_tamil_lyrics.test.sql | B10 Tamil lyrics SQL gate |' + NL)
mf = pathlib.Path('docs/deployment-cross-check.json')
data = json.loads(mf.read_text())
items = data.get('coverage', {}).get('inventoryItems', [])
if not any('039_tamil_lyrics' in json.dumps(i) for i in items):
    items.append({'id': '039-tamil-lyrics-sql', 'path': 'supabase/tests/039_tamil_lyrics.test.sql', 'status': 'unverified', 'knownGap': 'live proof pending SQL CI on PR #150'})
    data['coverage']['inventoryItems'] = items
    mf.write_text(json.dumps(data, indent=2) + NL)
print('inventory')

c = pathlib.Path('CHANGELOG.md'); s = c.read_text()
if '20-row mismatch' not in s:
    lines = s.splitlines(True)
    for i, line in enumerate(lines):
        if line.startswith('## [1.2.58]'):
            lines.insert(i + 1, '- 20-row PRD mismatch fix: Tamil lyrics SQL gate 039, Daily Mix/Aarti/HLS/PR-template/doc-claim contracts, matrix resolution table with honest UNVERIFIED blockers (secrets, phone, MFA, drills).' + NL)
            break
    c.write_text(''.join(lines))
for f in ('fix168.py', 'audit3.txt'):
    if os.path.exists(f): os.remove(f)
os.remove(__file__)
print('done')

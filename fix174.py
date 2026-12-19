import pathlib, os
NL = chr(10)
p = pathlib.Path('supabase/tests/039_tamil_lyrics.test.sql')
s = p.read_text()
s = s.replace('(title_en, slug, artist_id, status)', '(title_en, slug, artist_id, status, duration_sec)')
s = s.replace("'draft') returning", "'draft', 180) returning")
p.write_text(s)
inv = pathlib.Path('docs/feature-inventory-checklist.md')
lines = inv.read_text().splitlines()
row = [l for l in lines if '039_tamil_lyrics' in l]
lines = [l for l in lines if '039_tamil_lyrics' not in l]
for i, l in enumerate(lines):
    if '039_audit_settings_action' in l:
        lines.insert(i + 1, row[0] if row else '- [ ] `039_tamil_lyrics.test.sql` - B10 Tamil lyrics roundtrip + uniqueness; unverified until SQL CI green')
        break
inv.write_text(NL.join(lines) + NL)
os.remove(__file__)
print('done')

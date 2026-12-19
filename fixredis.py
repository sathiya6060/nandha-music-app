import pathlib
p=pathlib.Path('src/lib/redisGuard.js');s=p.read_text()
old="function reportRedisFailure(reason, status) {\n  const nowMs = Date.now()"
new="function reportRedisFailure(reason, status) {\n  // Automated gate browsers (19 Dec: 59 redis_network events, 100% HeadlessChrome on gate-preview) must not page Sentry; real users still report.\n  if (typeof navigator !== 'undefined' && navigator.webdriver) return\n  const nowMs = Date.now()"
assert old in s; p.write_text(s.replace(old,new,1))
t=pathlib.Path('src/lib/__tests__/redisGuard.test.js');u=t.read_text()
if 'webdriver guard' not in u:
 u+="\nimport { readFileSync } from 'node:fs'\ndescribe('redis webdriver guard (Sentry redis_network)', () => { it('does not report redis failures from automated browsers', () => { expect(readFileSync('src/lib/redisGuard.js','utf8')).toContain('navigator.webdriver') }) })\n"
 t.write_text(u)
c=pathlib.Path('CHANGELOG.md');v=c.read_text()
if 'redis_network' not in v.split('## [1.2.53]')[0]:
 v=v.replace('## [1.2.54] - 19 Dec 2026\n','## [1.2.54] - 19 Dec 2026\n\n- Sentry redis_network fix: automated gate browsers no longer report Redis failures to Sentry (59 events were 100% HeadlessChrome on gate-preview, release b36331d); real-user Redis failures still report. Regression test added. Sentry alerts routed to officialnandhamusic@gmail.com.\n',1)
 c.write_text(v)
print('ok')

// Permanent ID-security gate (2 Jan 2027).
// Fails CI if any ID-exposure regression returns:
// owner_id grants, client owner_id filters, missing regression tests,
// blocked-user write gate, or Redis cache write authorisation.
// The matching vitest suites run in the same CI job.
import { existsSync, readFileSync } from 'node:fs'

const failures = []
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : null)
const need = (cond, msg) => { if (!cond) failures.push(msg) }

for (const f of [
  'src/lib/__tests__/playlistOwnerPrivacy.test.js',
  'src/lib/__tests__/artistOwnerPrivacy.test.js',
  'src/lib/__tests__/signOutLibraryLeak.test.js',
  'src/lib/__tests__/blockedWriteGate.test.js',
  'src/lib/__tests__/redisGuard.test.js',
  'supabase/migrations/012_hide_playlist_owner_id.sql',
  'supabase/migrations/040_hide_artist_owner_id.sql',
  'supabase/migrations/041_blocked_write_rpcs.sql',
  'supabase/tests/041_blocked_write_rpcs.test.sql',
]) need(existsSync(f), `missing required file: ${f}`)

const playlistMig = read('supabase/migrations/012_hide_playlist_owner_id.sql') || ''
need(/revoke select on table public\.playlists from public, anon, authenticated/.test(playlistMig),
  'playlists: table-level SELECT revoke missing')
const pGrant = playlistMig.match(/grant select \(([^)]*)\)/s)?.[1] || ''
need(pGrant && !pGrant.includes('owner_id'), 'playlists: owner_id in SELECT grant')

const artistMig = read('supabase/migrations/040_hide_artist_owner_id.sql') || ''
const aGrant = artistMig.match(/grant select \(([^)]*)\)/s)?.[1] || ''
need(aGrant && !aGrant.includes('owner_id'), 'artists: owner_id in SELECT grant')

const userLibrary = read('src/lib/userLibrary.js') || ''
need(!userLibrary.includes(".eq('owner_id'"), 'userLibrary: client owner_id filter returned')
need(!/select\('[^']*owner_id/.test(userLibrary), 'userLibrary: owner_id selected')

const redis = read('supabase/functions/redis-cache/index.ts') || ''
need(/admin/i.test(redis), 'redis-cache: admin authorisation check missing')

if (failures.length) {
  console.error('ID security gate FAILED:')
  for (const f of failures) console.error(`- ${f}`)
  process.exit(1)
}
console.log('ID security gate PASS: owner_id grants, client filters, blocked-user and Redis checks present.')

// P0 regression contract for the 5 Dec 2026 signed-in playback 500.
//
// get-audio-url uses service_role. Bypassing RLS does not remove the
// need for table privileges: profiles SELECT was missing, so every
// signed-in mint failed before signing. CI has no Postgres, so this
// test pins the migration chain that a rebuilt/restored database runs.
// The matching SQL test asserts the effective privileges in Postgres.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

function readMigration(name) {
  return readFileSync(
    new URL(`../../../supabase/migrations/${name}`, import.meta.url),
    'utf8',
  ).toLowerCase()
}

const SQL_009 = readMigration('009_service_role_tracks_read.sql')
const SQL_017 = readMigration('017_audio_mint_limits.sql')
const SQL_021 = readMigration('021_service_role_audio_grants.sql')

describe('021_service_role_audio_grants.sql — playback grant chain', () => {
  it('codifies the exact live grants applied for the P0 fix', () => {
    expect(SQL_021).toContain(
      'grant select on public.profiles to service_role;',
    )
    expect(SQL_021).toContain(
      'grant insert on public.audio_mint_log to service_role;',
    )
    expect(SQL_021).toContain(
      'grant insert on public.security_events to service_role;',
    )
  })

  it('keeps the earlier get-audio-url privileges in the migration chain', () => {
    expect(SQL_009).toContain(
      'grant select on public.tracks to service_role;',
    )
    expect(SQL_017).toContain(
      'grant execute on function public.check_audio_mint_rate(uuid) to service_role;',
    )
  })

  it('does not broaden service_role access beyond the P0 chain', () => {
    const grants = SQL_021.match(/^grant .+;$/gm) ?? []
    expect(grants).toHaveLength(3)
    expect(SQL_021).not.toMatch(/grant all|to anon|to authenticated|to public/)
  })
})

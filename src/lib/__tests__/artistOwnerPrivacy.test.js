import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const migration = readFileSync(
  new URL('../../../supabase/migrations/040_hide_artist_owner_id.sql', import.meta.url),
  'utf8',
)
const submitTrack = readFileSync(
  new URL('../../pages/SubmitTrack.jsx', import.meta.url),
  'utf8',
)
const catalogState = readFileSync(
  new URL('../catalog/catalogState.js', import.meta.url),
  'utf8',
)

describe('artist owner privacy', () => {
  it('revokes table-level select and grants columns without owner_id', () => {
    expect(migration).toContain(
      'revoke select on table public.artists from public, anon, authenticated',
    )
    const grant = migration.match(/grant select \(([^)]*)\)/s)?.[1] || ''
    for (const column of ['id', 'name', 'name_ta', 'bio_en', 'bio_ta', 'socials']) {
      expect(grant).toContain(column)
    }
    expect(grant).not.toContain('owner_id')
    expect(migration).toContain('on table public.artists to anon, authenticated')
  })

  it('owner update policy carries a WITH CHECK pinning owner_id', () => {
    expect(migration).toContain('create policy "artists: owner update"')
    expect(migration).toContain(
      'with check (owner_id = auth.uid() and public.is_artist() and not public.is_blocked())',
    )
  })

  it('own profiles come from a definer RPC that never returns owner_id', () => {
    expect(migration).toContain('create or replace function public.my_artist_profiles()')
    expect(migration).toContain('security definer')
    expect(migration).toContain('set search_path = public')
    expect(migration).toContain('where a.owner_id = auth.uid()')
    expect(migration).toContain(
      'revoke execute on function public.my_artist_profiles() from anon',
    )
    expect(migration).toContain(
      'grant execute on function public.my_artist_profiles() to authenticated',
    )
    const returns = migration.match(/returns table \(([^)]*)\)/s)?.[1] || ''
    expect(returns).toContain('id uuid')
    expect(returns).not.toContain('owner_id')
  })

  it('client never filters or selects artists by owner_id', () => {
    expect(submitTrack).not.toContain(".eq('owner_id'")
    expect(submitTrack).toContain("rpc('my_artist_profiles')")
    expect(catalogState).not.toMatch(/from\('artists'\)\s*\.select\('[^']*owner_id/)
    expect(catalogState).toContain(
      ".select('id, name, name_ta, bio_en, bio_ta, socials')",
    )
  })
})

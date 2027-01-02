import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const migration = readFileSync(
  new URL('../../../supabase/migrations/012_hide_playlist_owner_id.sql', import.meta.url),
  'utf8',
)
const userLibrary = readFileSync(new URL('../userLibrary.js', import.meta.url), 'utf8')

describe('playlist owner privacy', () => {
  it('revokes table-level select and grants columns without owner_id', () => {
    expect(migration).toContain('revoke select on table public.playlists from public, anon, authenticated')
    const grant = migration.match(/grant select \(([^)]*)\)/s)?.[1] || ''
    expect(grant).toContain('title_en')
    expect(grant).not.toContain('owner_id')
  })

  it('client never filters or selects by owner_id', () => {
    expect(userLibrary).not.toContain(".eq('owner_id'")
    expect(userLibrary).not.toMatch(/select\('[^']*owner_id/)
  })
})

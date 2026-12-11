// Review follow-up (10 Dec 2026): raw DB/storage error text must never
// reach the admin / artist UI; our own plain-sentence errors still do.
import { describe, it, expect, vi } from 'vitest'

vi.mock('../supabase.js', () => ({ isSupabaseConfigured: true, supabase: null }))
vi.mock('../cache.js', () => ({ invalidateCatalog: async () => {} }))
vi.mock('../monitoring.js', () => ({ reportError: () => {} }))
vi.mock('../catalog/catalogState.js', () => ({ clearCatalogRowCache: () => {} }))

import { isAppMessage, adminErrorMessage, adminDeleteErrorMessage } from '../admin/adminErrors.js'

const t = (k) => k

describe('admin error messages', () => {
  it('shows our own plain errors', () => {
    const err = new Error('A track with this title already exists.')
    expect(isAppMessage(err)).toBe(true)
    expect(adminErrorMessage(err, t)).toBe('admin.saveFailed — A track with this title already exists.')
  })

  it('hides PostgREST / Postgres error text', () => {
    const db = {
      message: 'duplicate key value violates unique constraint "tracks_slug_key"',
      code: '23505',
      details: 'Key (slug)=(x) already exists.',
    }
    expect(isAppMessage(db)).toBe(false)
    expect(adminErrorMessage(db, t)).toBe('admin.saveFailed')
    expect(adminDeleteErrorMessage(db, t)).toBe('admin.deleteFailed')
  })

  it('hides schema words even without a code', () => {
    expect(isAppMessage(new Error('relation "public.x" does not exist'))).toBe(false)
  })

  it('keeps the specific RLS / permission messages', () => {
    expect(adminErrorMessage({ message: 'new row violates row-level security policy' }, t)).toBe('admin.roleNotSetup')
    expect(adminErrorMessage({ message: 'permission denied for table tracks', code: '42501' }, t)).toBe('admin.dbPermissionsMissing')
  })
})

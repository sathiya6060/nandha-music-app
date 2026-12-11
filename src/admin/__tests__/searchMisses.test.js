// Regression (10 Dec 2026): no-result searches must reach the server
// log (migration 031) so the admin sees what FANS searched, not just
// the admin's own browser; Analytics reads the server log and falls
// back to local honestly; Royalties states what it counts.
import { readFileSync } from 'node:fs'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import en from '../../locales/en.js'
import ta from '../../locales/ta.js'
import hi from '../../locales/hi.js'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  serverRecord: vi.fn(),
}))

vi.mock('../../lib/supabase.js', () => ({
  isSupabaseConfigured: true,
  supabase: { rpc: (...args) => mocks.rpc(...args) },
}))

// adminStore's other dependencies are irrelevant here.
vi.mock('../../lib/cache.js', () => ({
  invalidateTrack: vi.fn(),
  invalidateHome: vi.fn(),
  invalidateSearch: vi.fn(),
}))
vi.mock('../../lib/monitoring.js', () => ({ reportError: vi.fn() }))

// adminStore sees a spy; the real implementation is tested via importActual.
vi.mock('../../lib/serverSearch.js', () => ({
  recordSearchMissServer: (...args) => mocks.serverRecord(...args),
}))

const store = new Map()
beforeEach(() => {
  store.clear()
  mocks.rpc.mockReset()
  mocks.serverRecord.mockReset()
  mocks.serverRecord.mockResolvedValue(true)
  vi.stubGlobal('localStorage', {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('adminStore.recordNoResultSearch -> server log', () => {
  it('sends the trimmed query to the server AND keeps the local list', async () => {
    const { recordNoResultSearch, getNoResultSearches } = await import('../../lib/adminStore.js')
    recordNoResultSearch('  Sivan Song  ')
    expect(mocks.serverRecord).toHaveBeenCalledTimes(1)
    expect(mocks.serverRecord).toHaveBeenCalledWith('Sivan Song')
    expect(getNoResultSearches()).toEqual([
      expect.objectContaining({ query: 'Sivan Song', count: 1 }),
    ])
  })

  it('does not call the server for an empty query', async () => {
    const { recordNoResultSearch } = await import('../../lib/adminStore.js')
    recordNoResultSearch('   ')
    recordNoResultSearch(null)
    expect(mocks.serverRecord).not.toHaveBeenCalled()
  })

  it('a failing server call never throws into the search page', async () => {
    mocks.serverRecord.mockRejectedValue(new Error('offline'))
    const { recordNoResultSearch } = await import('../../lib/adminStore.js')
    expect(() => recordNoResultSearch('x')).not.toThrow()
    await Promise.resolve()
  })
})

describe('serverSearch.recordSearchMissServer (real implementation)', () => {
  async function real() {
    return vi.importActual('../../lib/serverSearch.js')
  }

  it('calls record_search_miss with the normalised query', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null })
    const { recordSearchMissServer } = await real()
    await expect(recordSearchMissServer('  Hello   World ')).resolves.toBe(true)
    expect(mocks.rpc).toHaveBeenCalledWith('record_search_miss', { p_query: 'hello world' })
  })

  it('skips empty and over-100-character queries', async () => {
    const { recordSearchMissServer } = await real()
    await expect(recordSearchMissServer('')).resolves.toBe(false)
    await expect(recordSearchMissServer('x'.repeat(101))).resolves.toBe(false)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('resolves false (never throws) on an RPC error or a thrown call', async () => {
    const { recordSearchMissServer } = await real()
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } })
    await expect(recordSearchMissServer('abc')).resolves.toBe(false)
    mocks.rpc.mockRejectedValueOnce(new Error('network'))
    await expect(recordSearchMissServer('abc')).resolves.toBe(false)
  })
})

describe('Analytics + Royalties source contract', () => {
  const analytics = readFileSync('src/admin/Analytics.jsx', 'utf8')
  const royalties = readFileSync('src/admin/RoyaltiesAdmin.jsx', 'utf8')

  it('Analytics reads search_misses with paging and falls back to local honestly', () => {
    expect(analytics).toContain(".from('search_misses')")
    expect(analytics).toContain('.range(from, to)')
    expect(analytics).toContain('SEARCH_MISS_READ_CAP')
    expect(analytics).toContain('getNoResultSearches()')
    expect(analytics).toContain("t('admin.noResultLocalFallback')")
    expect(analytics).toContain("t('admin.noResultServerNote')")
  })

  it('RoyaltiesAdmin shows the counting-scope note', () => {
    expect(royalties).toContain("t('admin.royaltiesCountNote')")
  })

  it('new locale keys exist in en/ta/hi and are translated', () => {
    expect(en['admin.royaltiesCountNote']).toBe(
      'Counts signed-in listens of 30 s or more; guest 5-second previews are not counted.',
    )
    for (const key of [
      'admin.royaltiesCountNote',
      'admin.noResultServerNote',
      'admin.noResultLocalFallback',
      'admin.noResultCapped',
    ]) {
      expect(en[key], key).toBeTruthy()
      expect(ta[key], key).toBeTruthy()
      expect(hi[key], key).toBeTruthy()
      expect(ta[key], key).not.toBe(en[key])
      expect(hi[key], key).not.toBe(en[key])
    }
    expect(ta['admin.royaltiesCountNote']).toMatch(/[\u0B80-\u0BFF]/)
    expect(hi['admin.royaltiesCountNote']).toMatch(/[\u0900-\u097F]/)
  })
})

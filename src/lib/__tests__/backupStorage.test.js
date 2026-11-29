// Nandha Music — backupStorage tests (item #7, 29 Nov 2026).
//
// The point of this suite is the safety proof: the backup script can
// never write or delete. Dry-run mode must make zero network calls,
// live mode may only ever issue Storage list requests, and any other
// request shape is rejected before it is sent.
import { describe, expect, it, vi } from 'vitest'
import {
  BACKUP_BUCKETS,
  assertReadOnlyRequest,
  buildListRequest,
  inventoryPlan,
  runBackupInventory,
  summariseInventory,
  validateBackupEnv,
} from '../backupStorage.js'

const ENV = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key-never-printed',
}
const OTHER_ENV = { ...ENV, SUPABASE_URL: 'https://other.supabase.co' }

describe('validateBackupEnv', () => {
  it('passes when both vars are present', () => {
    expect(validateBackupEnv(ENV)).toEqual({ ok: true })
  })

  it('names the missing vars and never echoes values', () => {
    const result = validateBackupEnv({ SUPABASE_URL: 'https://example.supabase.co' })
    expect(result).toEqual({ ok: false, missing: ['SUPABASE_SERVICE_ROLE_KEY'] })
    expect(JSON.stringify(result)).not.toContain('service-role')
    expect(validateBackupEnv({})).toEqual({
      ok: false,
      missing: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
    })
    expect(validateBackupEnv({ SUPABASE_URL: '   ', SUPABASE_SERVICE_ROLE_KEY: '' })).toEqual({
      ok: false,
      missing: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
    })
  })
})

describe('buildListRequest', () => {
  it('builds only the Storage list endpoint, with no credentials in the URL', () => {
    const req = buildListRequest({ supabaseUrl: ENV.SUPABASE_URL, bucket: 'audio' })
    expect(req.method).toBe('POST')
    expect(req.url).toBe('https://example.supabase.co/storage/v1/object/list/audio')
    expect(req.url).not.toContain('service-role')
    expect(req.body).toEqual({
      limit: 1000,
      offset: 0,
      sortBy: { column: 'name', order: 'asc' },
    })
  })

  it('rejects non-https URLs, bad bucket names, and bad paging', () => {
    expect(() => buildListRequest({ supabaseUrl: 'http://x.co', bucket: 'audio' })).toThrow(
      /https/,
    )
    expect(() => buildListRequest({ supabaseUrl: ENV.SUPABASE_URL, bucket: '../x' })).toThrow(
      /bucket/,
    )
    expect(() => buildListRequest({ supabaseUrl: ENV.SUPABASE_URL, bucket: 'audio', limit: 0 })).toThrow(
      /limit/,
    )
    expect(() =>
      buildListRequest({ supabaseUrl: ENV.SUPABASE_URL, bucket: 'audio', offset: -1 }),
    ).toThrow(/offset/)
  })
})

describe('assertReadOnlyRequest — the write/delete guard', () => {
  const listReq = buildListRequest({ supabaseUrl: ENV.SUPABASE_URL, bucket: 'covers' })

  it('accepts a genuine list request for a known bucket', () => {
    expect(assertReadOnlyRequest(listReq, ENV.SUPABASE_URL)).toBe(true)
  })

  it('rejects DELETE / PUT / PATCH outright', () => {
    for (const method of ['DELETE', 'PUT', 'PATCH', 'GET']) {
      expect(() => assertReadOnlyRequest({ ...listReq, method }, ENV.SUPABASE_URL)).toThrow(
        /read-only/,
      )
    }
  })

  it('rejects POSTs to any other path, including object upload/delete paths', () => {
    const evil = [
      'https://example.supabase.co/storage/v1/object/audio/song.mp3',
      'https://example.supabase.co/storage/v1/object/remove',
      'https://example.supabase.co/storage/v1/bucket',
      'https://example.supabase.co/rest/v1/tracks',
    ]
    for (const url of evil) {
      expect(() => assertReadOnlyRequest({ method: 'POST', url }, ENV.SUPABASE_URL)).toThrow(
        /read-only/,
      )
    }
  })

  it('rejects list requests for unknown buckets and other projects', () => {
    expect(() =>
      assertReadOnlyRequest(
        buildListRequest({ supabaseUrl: ENV.SUPABASE_URL, bucket: 'audio' }),
        OTHER_ENV.SUPABASE_URL,
      ),
    ).toThrow(/read-only/)
    const forged = {
      method: 'POST',
      url: 'https://example.supabase.co/storage/v1/object/list/evil-bucket',
    }
    expect(() => assertReadOnlyRequest(forged, ENV.SUPABASE_URL)).toThrow(/unknown bucket/)
  })
})

describe('inventoryPlan (dry-run)', () => {
  it('plans exactly one first-page list request per bucket, and nothing else', () => {
    const plan = inventoryPlan({ supabaseUrl: ENV.SUPABASE_URL })
    expect(plan).toHaveLength(BACKUP_BUCKETS.length)
    expect(plan.map((r) => r.url)).toEqual(
      BACKUP_BUCKETS.map((b) => `https://example.supabase.co/storage/v1/object/list/${b}`),
    )
    expect(plan.every((r) => r.method === 'POST')).toBe(true)
  })

  it('rejects unknown buckets', () => {
    expect(() => inventoryPlan({ supabaseUrl: ENV.SUPABASE_URL, buckets: ['nope'] })).toThrow(
      /unknown bucket/,
    )
  })
})

describe('runBackupInventory', () => {
  it('dry-run NEVER calls fetch — not even once', async () => {
    const fetchImpl = vi.fn(() => {
      throw new Error('fetch must not be called in dry-run')
    })
    const result = await runBackupInventory({ env: ENV, mode: 'dry-run', fetchImpl })
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(result.requestsMade).toBe(0)
    expect(result.inventory).toBeNull()
    expect(result.plan).toHaveLength(BACKUP_BUCKETS.length)
  })

  it('refuses to run at all when env is missing — before any fetch', async () => {
    const fetchImpl = vi.fn()
    await expect(runBackupInventory({ env: {}, mode: 'live', fetchImpl })).rejects.toThrow(
      /missing env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY/,
    )
    expect(fetchImpl).not.toHaveBeenCalled()
    await expect(runBackupInventory({ env: {}, mode: 'dry-run', fetchImpl })).rejects.toThrow(
      /missing env/,
    )
  })

  it('live mode only issues list requests, pages to the end, and tolerates a missing bucket', async () => {
    const calls = []
    const fetchImpl = vi.fn(async (url, init) => {
      calls.push({ url, method: init.method })
      if (url.endsWith('/list/previews')) {
        return { ok: false, status: 404, json: async () => ({}) }
      }
      if (url.endsWith('/list/audio') && JSON.parse(init.body).offset === 0) {
        // First page full (1000 rows) forces a second page; second is short.
        return {
          ok: true,
          json: async () =>
            Array.from({ length: 1000 }, (_, i) => ({
              name: `song-${i}.mp3`,
              metadata: { size: 100 },
            })),
        }
      }
      return {
        ok: true,
        json: async () => [{ name: 'cover.jpg', metadata: { size: 500 } }],
      }
    })
    const result = await runBackupInventory({ env: ENV, mode: 'live', fetchImpl })
    // audio 2 pages + covers 1 page + previews 404 = 4 requests, all list calls.
    expect(result.requestsMade).toBe(4)
    expect(calls.every((c) => c.method === 'POST')).toBe(true)
    expect(calls.every((c) => /\/storage\/v1\/object\/list\//.test(c.url))).toBe(true)
    expect(calls.some((c) => /DELETE|PUT|remove|upload/i.test(c.url))).toBe(false)
    expect(result.inventory.previews).toEqual({ missing: true, rows: [] })
    // audio: 1000-row page + 1-row page; covers: 1 row; previews: missing.
    expect(result.summary.totalObjects).toBe(1002)
    expect(result.summary.totalBytes).toBe(1000 * 100 + 500 + 500)
    // The service_role key is sent as a header by the CLI, never in the URL.
    expect(calls.every((c) => !c.url.includes('service-role'))).toBe(true)
  })

  it('live mode fails loudly (no partial silent success) on a non-404 HTTP error', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) }))
    await expect(runBackupInventory({ env: ENV, mode: 'live', fetchImpl })).rejects.toThrow(
      /HTTP 401/,
    )
  })
})

describe('summariseInventory', () => {
  it('counts objects and bytes, ignoring rows without names or sizes', () => {
    const summary = summariseInventory({
      audio: [{ name: 'a.mp3', metadata: { size: 10 } }, { name: 'b.mp3', metadata: {} }, null],
      covers: [],
    })
    expect(summary).toEqual({
      buckets: {
        audio: { objects: 2, bytes: 10 },
        covers: { objects: 0, bytes: 0 },
      },
      totalObjects: 2,
      totalBytes: 10,
    })
  })
})

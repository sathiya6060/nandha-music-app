// Item 17 — artist submit -> admin review (approve/reject).
// Mocks the Supabase client (same vi.hoisted pattern as
// supabaseAdmin.test.js) with storage.move added for the approve
// relocation.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const ARTIST_UUID = '11111111-2222-3333-4444-555555555555'
const USER_UUID = '99999999-8888-7777-6666-555555555555'
const TRACK_UUID = '22222222-3333-4444-5555-666666666666'

const { tableResults, fakeSupabase, queryLog, storageCalls, storageState, logCalls } = vi.hoisted(() => {
  const tableResults = new Map()
  const queryLog = []
  const storageCalls = []
  // Review fix (10 Dec 2026, M3): swappable move result + listing so
  // the approve-retry path can be exercised.
  const storageState = { moveError: null, objects: new Set() }
  // M8: audit entries are captured here.
  const logCalls = []
  function makeQuery(table, result) {
    const q = {}
    const chain = (method) => (...args) => {
      queryLog.push({ table, method, args })
      return q
    }
    q.select = chain('select')
    q.eq = chain('eq')
    q.upsert = chain('upsert')
    q.insert = chain('insert')
    q.update = chain('update')
    q.delete = chain('delete')
    q.single = () => {
      queryLog.push({ table, method: 'single' })
      return Promise.resolve(result.single ?? result)
    }
    q.maybeSingle = () => {
      queryLog.push({ table, method: 'maybeSingle' })
      return Promise.resolve(result.single ?? result)
    }
    q.then = (onF, onR) => Promise.resolve(result.then ?? result).then(onF, onR)
    return q
  }
  const fakeSupabase = {
    from: (table) => {
      const entry = tableResults.get(table) ?? { data: null, error: null }
      const result = Array.isArray(entry) ? entry.shift() ?? { data: null, error: null } : entry
      return makeQuery(table, result)
    },
    storage: {
      from: (bucket) => ({
        upload: async (path, file, opts) => {
          storageCalls.push({ bucket, method: 'upload', path, opts })
          return { error: null }
        },
        remove: async (paths) => {
          storageCalls.push({ bucket, method: 'remove', paths })
          return { error: null }
        },
        move: async (from, to) => {
          storageCalls.push({ bucket, method: 'move', from, to })
          return { error: storageState.moveError }
        },
        list: async (dir, opts) => {
          storageCalls.push({ bucket, method: 'list', dir, opts })
          const name = opts?.search || ''
          return {
            data: storageState.objects.has(`${dir}/${name}`) ? [{ name }] : [],
            error: null,
          }
        },
        getPublicUrl: (path) => ({ data: { publicUrl: `https://cdn.example/${path}` } }),
      }),
    },
    auth: {
      getUser: async () => ({ data: { user: null } }),
      getSession: async () => ({ data: { session: { access_token: 'test-user-jwt' } } }),
    },
  }
  return { tableResults, fakeSupabase, queryLog, storageCalls, storageState, logCalls }
})

vi.mock('../config.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    config: {
      ...actual.config,
      supabaseUrl: 'https://example.supabase.co',
      supabasePublishableKey: 'test-publishable-key',
    },
  }
})
vi.mock('../supabase.js', () => ({ supabase: fakeSupabase, isSupabaseConfigured: true }))
vi.mock('../cache.js', () => ({ invalidateCatalog: async () => {} }))
vi.mock('../auditLog.js', () => ({
  logAdminAction: async (...args) => {
    logCalls.push(args)
    return true
  },
}))
vi.mock('../supabaseCatalog.js', () => ({
  isUuid: (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || '')),
  resolveTrackDbIds: async () => new Map(),
  clearCatalogRowCache: () => {},
}))

import { submitTrackForReview, reviewTrack } from '../supabaseAdmin.js'

const SAVED_ROW = {
  id: TRACK_UUID,
  slug: 'new-song',
  title_en: 'New Song',
  title_ta: null,
  artist_id: ARTIST_UUID,
  album_id: null,
  composer: null,
  lyricist: null,
  genre: 'Melody',
  language: 'Tamil',
  duration_sec: 180,
  audio_128_url: `audio/submissions/${USER_UUID}/new-song.mp3`,
  audio_320_url: `audio/submissions/${USER_UUID}/new-song.mp3`,
  cover_url: null,
  status: 'draft',
  plays: 0,
  release_date: null,
  hook_start_sec: 0,
  hook_duration_sec: 30,
  description: null,
  story: null,
  scheduled_at: null,
  // M3 (review fix 10 Dec 2026): a decision needs a pending row.
  review_status: 'pending',
}

const AUDIO_FILE = { name: 'song.mp3', type: 'audio/mpeg', size: 1024 }

beforeEach(() => {
  tableResults.clear()
  queryLog.length = 0
  storageCalls.length = 0
  logCalls.length = 0
  storageState.moveError = null
  storageState.objects = new Set()
  // Tigris migration fallback: Edge explicitly returns Supabase, so
  // these legacy submission/move assertions remain the fallback proof.
  vi.stubGlobal('fetch', vi.fn(async (_url, opts) => {
    const body = JSON.parse(opts.body)
    const path = body.action === 'move-submission'
      ? 'audio/new-song.mp3'
      : `audio/submissions/${USER_UUID}/${body.slug}.mp3`
    return { ok: true, status: 200, json: async () => ({ ok: true, provider: 'supabase', path }) }
  }))
})

describe('submitTrackForReview', () => {
  it('uploads to the submissions/ prefix and saves draft + pending', async () => {
    tableResults.set('tracks', { data: SAVED_ROW, error: null, single: { data: SAVED_ROW, error: null } })
    tableResults.set('lyrics', { data: [], error: null })
    const saved = await submitTrackForReview(
      { titleEn: 'New Song', titleTa: '', artistId: ARTIST_UUID, genre: 'Melody' },
      { audioFile: AUDIO_FILE, userId: USER_UUID },
    )
    expect(saved.slug).toBe('new-song')
    expect(storageCalls).toContainEqual(
      expect.objectContaining({ bucket: 'audio', method: 'upload', path: `audio/submissions/${USER_UUID}/new-song.mp3` }),
    )
    // C-H2 (full audit, batch 2): the artist submit path saves a NEW
    // track with a plain INSERT, never an upsert on slug — the old
    // upsert silently overwrote the existing track on a slug
    // collision. The row payload is unchanged.
    const insert = queryLog.find((c) => c.table === 'tracks' && c.method === 'insert')
    expect(insert).toBeTruthy()
    expect(queryLog.find((c) => c.table === 'tracks' && c.method === 'upsert')).toBeUndefined()
    expect(insert.args[0]).toMatchObject({
      status: 'draft',
      review_status: 'pending',
      submitted_by: USER_UUID,
      audio_128_url: `audio/submissions/${USER_UUID}/new-song.mp3`,
    })
  })

  it('removes the just-uploaded audio when the DB save fails (no orphan)', async () => {
    const calls = []
    vi.stubGlobal('fetch', vi.fn(async (_url, opts) => {
      const body = JSON.parse(opts.body)
      calls.push(body.action)
      const path = `audio/submissions/${USER_UUID}/${body.slug}.mp3`
      return { ok: true, status: 200, json: async () => ({ ok: true, provider: 'supabase', path }) }
    }))
    const failure = { data: null, error: { message: 'insert blocked' } }
    tableResults.set('tracks', { ...failure, single: failure })
    tableResults.set('lyrics', { data: [], error: null })
    await expect(
      submitTrackForReview(
        { titleEn: 'New Song', titleTa: '', artistId: ARTIST_UUID, genre: 'Melody' },
        { audioFile: AUDIO_FILE, userId: USER_UUID },
      ),
    ).rejects.toThrow()
    expect(calls).toContain('delete-submission-orphan')
    // Supabase-bucket fallback: the legacy object is removed too.
    expect(storageCalls).toContainEqual(
      expect.objectContaining({ bucket: 'audio', method: 'remove', paths: [`audio/submissions/${USER_UUID}/new-song.mp3`] }),
    )
  })

  it('does not call the cleanup on a successful submit', async () => {
    const calls = []
    vi.stubGlobal('fetch', vi.fn(async (_url, opts) => {
      const body = JSON.parse(opts.body)
      calls.push(body.action)
      return { ok: true, status: 200, json: async () => ({ ok: true, provider: 'supabase', path: `audio/submissions/${USER_UUID}/${body.slug}.mp3` }) }
    }))
    tableResults.set('tracks', { data: SAVED_ROW, error: null, single: { data: SAVED_ROW, error: null } })
    tableResults.set('lyrics', { data: [], error: null })
    await submitTrackForReview(
      { titleEn: 'New Song', titleTa: '', artistId: ARTIST_UUID, genre: 'Melody' },
      { audioFile: AUDIO_FILE, userId: USER_UUID },
    )
    expect(calls).not.toContain('delete-submission-orphan')
  })

  it('rejects an incomplete submission before any upload starts', async () => {
    await expect(
      submitTrackForReview({ titleEn: '', artistId: '' }, { audioFile: null, userId: USER_UUID }),
    ).rejects.toThrow('Submission is incomplete')
    expect(storageCalls).toEqual([])
  })
})

describe('reviewTrack', () => {
  it('approve moves submissions/ audio to the live path, then marks approved', async () => {
    tableResults.set('tracks', [
      { data: { ...SAVED_ROW }, error: null, single: { data: { ...SAVED_ROW }, error: null } },
      { data: [{ id: TRACK_UUID }], error: null },
    ])
    const result = await reviewTrack(TRACK_UUID, 'approved', { reviewerId: USER_UUID })
    expect(result).toMatchObject({ dbId: TRACK_UUID, decision: 'approved', audioMoved: true })
    expect(storageCalls).toContainEqual(
      expect.objectContaining({
        bucket: 'audio',
        method: 'move',
        from: `audio/submissions/${USER_UUID}/new-song.mp3`,
        to: 'audio/new-song.mp3',
      }),
    )
    const update = queryLog.find((c) => c.table === 'tracks' && c.method === 'update')
    expect(update.args[0]).toMatchObject({
      review_status: 'approved',
      audio_128_url: 'audio/new-song.mp3',
      audio_320_url: 'audio/new-song.mp3',
    })
  })

  it('approve skips the move when the audio is already on a live path', async () => {
    const liveRow = { ...SAVED_ROW, audio_128_url: 'audio/new-song.mp3', audio_320_url: 'audio/new-song.mp3' }
    tableResults.set('tracks', [
      { data: liveRow, error: null, single: { data: liveRow, error: null } },
      { data: [{ id: TRACK_UUID }], error: null },
    ])
    const result = await reviewTrack(TRACK_UUID, 'approved', { reviewerId: USER_UUID })
    expect(result.audioMoved).toBe(false)
    expect(storageCalls.filter((c) => c.method === 'move')).toEqual([])
  })

  it('reject flips only the review columns and never moves audio', async () => {
    tableResults.set('tracks', { data: [{ id: TRACK_UUID }], error: null })
    const result = await reviewTrack(TRACK_UUID, 'rejected', { note: 'Audio is clipped', reviewerId: USER_UUID })
    expect(result).toEqual({ dbId: TRACK_UUID, decision: 'rejected', audioMoved: false })
    expect(storageCalls).toEqual([])
    const update = queryLog.find((c) => c.table === 'tracks' && c.method === 'update')
    expect(update.args[0]).toMatchObject({ review_status: 'rejected', review_note: 'Audio is clipped' })
  })

  it('trims and caps the reject note at 500 characters', async () => {
    tableResults.set('tracks', { data: [{ id: TRACK_UUID }], error: null })
    await reviewTrack(TRACK_UUID, 'rejected', { note: `  ${'x'.repeat(900)}  `, reviewerId: USER_UUID })
    const update = queryLog.find((c) => c.table === 'tracks' && c.method === 'update')
    expect(update.args[0].review_note).toBe('x'.repeat(500))
  })

  it('throws on an unknown decision', async () => {
    await expect(reviewTrack(TRACK_UUID, 'maybe')).rejects.toThrow('Unknown review decision')
  })

  // Review fixes (10 Dec 2026): M3 pending guard + idempotent retry, M8 audit.
  it('both decisions guard the UPDATE with review_status = pending', async () => {
    tableResults.set('tracks', [
      { data: { ...SAVED_ROW }, error: null, single: { data: { ...SAVED_ROW }, error: null } },
      { data: [{ id: TRACK_UUID }], error: null },
    ])
    await reviewTrack(TRACK_UUID, 'approved', { reviewerId: USER_UUID })
    expect(queryLog).toContainEqual({ table: 'tracks', method: 'eq', args: ['review_status', 'pending'] })
    queryLog.length = 0
    tableResults.set('tracks', { data: [{ id: TRACK_UUID }], error: null })
    await reviewTrack(TRACK_UUID, 'rejected', { note: 'x', reviewerId: USER_UUID })
    expect(queryLog).toContainEqual({ table: 'tracks', method: 'eq', args: ['review_status', 'pending'] })
  })

  it('approve refuses a track that is no longer pending and moves nothing', async () => {
    const approvedRow = { ...SAVED_ROW, review_status: 'approved' }
    tableResults.set('tracks', [{ data: approvedRow, error: null, single: { data: approvedRow, error: null } }])
    await expect(reviewTrack(TRACK_UUID, 'approved', { reviewerId: USER_UUID })).rejects.toThrow(
      /no longer pending/,
    )
    expect(storageCalls.filter((c) => c.method === 'move')).toEqual([])
    expect(queryLog.find((c) => c.table === 'tracks' && c.method === 'update')).toBeUndefined()
  })

  it('approve retry completes when an earlier move already landed (source gone, destination present)', async () => {
    storageState.moveError = { message: 'Object not found' }
    storageState.objects = new Set(['audio/new-song.mp3'])
    tableResults.set('tracks', [
      { data: { ...SAVED_ROW }, error: null, single: { data: { ...SAVED_ROW }, error: null } },
      { data: [{ id: TRACK_UUID }], error: null },
    ])
    const result = await reviewTrack(TRACK_UUID, 'approved', { reviewerId: USER_UUID })
    expect(result.audioMoved).toBe(true)
    const update = queryLog.find((c) => c.table === 'tracks' && c.method === 'update')
    expect(update.args[0]).toMatchObject({ review_status: 'approved', audio_128_url: 'audio/new-song.mp3' })
  })

  it('a failed move with the source still present keeps failing (no approval)', async () => {
    storageState.moveError = { message: 'move failed' }
    storageState.objects = new Set([`audio/submissions/${USER_UUID}/new-song.mp3`])
    tableResults.set('tracks', [
      { data: { ...SAVED_ROW }, error: null, single: { data: { ...SAVED_ROW }, error: null } },
      { data: [{ id: TRACK_UUID }], error: null },
    ])
    await expect(reviewTrack(TRACK_UUID, 'approved', { reviewerId: USER_UUID })).rejects.toMatchObject({
      message: 'move failed',
    })
    expect(queryLog.find((c) => c.table === 'tracks' && c.method === 'update')).toBeUndefined()
  })

  it('approve and reject are audit-logged', async () => {
    tableResults.set('tracks', [
      { data: { ...SAVED_ROW }, error: null, single: { data: { ...SAVED_ROW }, error: null } },
      { data: [{ id: TRACK_UUID }], error: null },
    ])
    await reviewTrack(TRACK_UUID, 'approved', { reviewerId: USER_UUID })
    tableResults.set('tracks', { data: [{ id: TRACK_UUID }], error: null })
    await reviewTrack(TRACK_UUID, 'rejected', { note: 'Audio is clipped', reviewerId: USER_UUID })
    expect(logCalls).toContainEqual([
      'track.update',
      'track',
      TRACK_UUID,
      { event: 'review_approve', slug: 'new-song', audio_moved: true },
    ])
    expect(logCalls).toContainEqual([
      'track.update',
      'track',
      TRACK_UUID,
      { event: 'review_reject', note: 'Audio is clipped' },
    ])
  })
})

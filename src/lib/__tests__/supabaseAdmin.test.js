// OCR fixes (27 Nov 2026): M3 lyrics-failure reporting, M5 publish
// without audio, M6 comma-safe title resolution, L6 upload validation.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// vi.mock factories are hoisted, so the fake client must be built with
// vi.hoisted (top-level variables are not visible inside factories).
const { tableResults, fakeSupabase, queryLog, storageState, logCalls } = vi.hoisted(() => {
  const tableResults = new Map()
  // Item #14: every admin write must log an audit entry — captured here.
  const logCalls = []
  // Every chained call is logged ({ table, method, args }) so tests
  // can assert call ORDER (e.g. playlist upsert-before-delete, C5).
  const queryLog = []
  // Storage upload behaviour is swappable per test (hanging upload
  // for the C6 timeout test, capturing impl for the downscale test).
  const storageState = { uploadImpl: async () => ({ error: null }), buckets: [] }

  function makeQuery(table, result) {
    const q = {}
    const chain = (method) => (...args) => {
      queryLog.push({ table, method, args })
      return q
    }
    q.select = chain('select')
    q.eq = chain('eq')
    q.or = chain('or')
    q.in = chain('in')
    q.order = chain('order')
    q.limit = chain('limit')
    q.upsert = chain('upsert')
    q.insert = chain('insert')
    q.update = chain('update')
    q.delete = chain('delete')
    q.single = () => {
      queryLog.push({ table, method: 'single' })
      return Promise.resolve(result)
    }
    q.maybeSingle = () => {
      queryLog.push({ table, method: 'maybeSingle' })
      return Promise.resolve(result)
    }
    q.then = (onF, onR) => Promise.resolve(result).then(onF, onR)
    return q
  }

  const fakeSupabase = {
    // A table entry may be a single result (reused for every call,
    // as before) or an ARRAY of results consumed in order — one per
    // .from() call — for functions that query the same table several
    // times with different expected results.
    from: (table) => {
      const entry = tableResults.get(table) ?? { data: null, error: null }
      const result = Array.isArray(entry)
        ? entry.shift() ?? { data: null, error: null }
        : entry
      return makeQuery(table, result)
    },
    storage: {
      // P1-3: the bucket of every upload is recorded so the guest
      // preview fallback can be asserted to hit "previews".
      from: (bucket) => ({
        upload: (...args) => {
          storageState.buckets.push(bucket)
          return storageState.uploadImpl(...args)
        },
        getPublicUrl: () => ({ data: { publicUrl: 'https://cdn.example/covers/x.webp' } }),
      }),
    },
    auth: {
      getUser: async () => ({ data: { user: null } }),
      getSession: async () => ({ data: { session: { access_token: 'test-user-jwt' } } }),
    },
  }

  return { tableResults, fakeSupabase, queryLog, storageState, logCalls }
})

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ARTIST_UUID = '11111111-2222-3333-4444-555555555555'
const TRACK_UUID = '22222222-3333-4444-5555-666666666666'
const ALBUM_UUID = '33333333-4444-5555-6666-777777777777'
const PLAYLIST_UUID = '44444444-5555-6666-7777-888888888888'

vi.mock('../supabase.js', () => ({
  supabase: fakeSupabase,
  isSupabaseConfigured: true,
}))

vi.mock('../cache.js', () => ({
  invalidateCatalog: async () => {},
}))

// Item #14: audit logging is captured, never sent anywhere.
vi.mock('../auditLog.js', () => ({
  logAdminAction: async (...args) => {
    logCalls.push(args)
    return true
  },
}))

vi.mock('../supabaseCatalog.js', () => ({
  isUuid: (v) => UUID_RE.test(String(v || '')),
  resolveTrackDbIds: async (ids) =>
    new Map((ids || []).map((id) => [id, UUID_RE.test(String(id || '')) ? id : null])),
  clearCatalogRowCache: () => {},
}))

import {
  saveTrackToSupabase,
  saveLyricsToSupabase,
  matchRowByFields,
  validateAudioFile,
  validateCoverFile,
  deleteTrackFromSupabase,
  saveAlbumToSupabase,
  countArtistDependents,
  deleteArtistFromSupabase,
  savePlaylistToSupabase,
  uploadCover,
  withTimeout,
  NO_ROWS_ERROR,
  UPLOAD_TIMEOUT_MS,
} from '../supabaseAdmin.js'
import { uploadPreviewClip } from '../admin/adminUploads.js'
import { config } from '../config.js'

describe('M5 — publish without audio is blocked', () => {
  it('throws before any DB work when publishing with no audio', async () => {
    await expect(
      saveTrackToSupabase({
        titleEn: 'No Audio Song',
        artistId: ARTIST_UUID,
        status: 'published',
        durationSec: 200,
      }),
    ).rejects.toThrow('Add an audio file before publishing')
  })

  it('allows a draft with no audio (180s placeholder stays draft-only)', async () => {
    const savedRow = {
      id: '22222222-3333-4444-5555-666666666666',
      slug: 'draft-no-audio',
      title_en: 'Draft Song',
      title_ta: null,
      artist_id: ARTIST_UUID,
      album_id: null,
      composer: null,
      lyricist: null,
      genre: 'Melody',
      language: 'Tamil',
      duration_sec: 180,
      audio_128_url: null,
      audio_320_url: null,
      cover_url: null,
      status: 'draft',
      plays: 0,
      release_date: null,
      hook_start_sec: 0,
      hook_duration_sec: 30,
      description: null,
      story: null,
      scheduled_at: null,
    }
    tableResults.set('tracks', { data: savedRow, error: null })
    tableResults.set('lyrics', { data: null, error: null })
    const saved = await saveTrackToSupabase({
      titleEn: 'Draft Song',
      artistId: ARTIST_UUID,
      status: 'draft',
      durationSec: 0,
      lyricsTa: [],
      lyricsEn: [],
    })
    expect(saved.status).toBe('draft')
    expect(saved.durationSec).toBe(180)
    expect(saved.lyricsOk).toBe(true)
  })
})

describe('C-H2 — new-track save never upserts on slug (full audit, batch 2)', () => {
  beforeEach(resetAdminMocks)

  it('inserts a new track and never calls upsert on tracks', async () => {
    const savedRow = {
      id: '22222222-3333-4444-5555-666666666666',
      slug: 'brand-new-song',
      title_en: 'Brand New Song',
      title_ta: null,
      artist_id: ARTIST_UUID,
      album_id: null,
      composer: null,
      lyricist: null,
      genre: 'Melody',
      language: 'Tamil',
      duration_sec: 200,
      audio_128_url: 'audio/brand-new-song.mp3',
      audio_320_url: 'audio/brand-new-song.mp3',
      cover_url: null,
      status: 'draft',
      plays: 0,
      release_date: null,
      hook_start_sec: 0,
      hook_duration_sec: 30,
      description: null,
      story: null,
      scheduled_at: null,
    }
    tableResults.set('tracks', { data: savedRow, error: null })
    tableResults.set('lyrics', { data: null, error: null })
    const saved = await saveTrackToSupabase({
      titleEn: 'Brand New Song',
      artistId: ARTIST_UUID,
      status: 'draft',
      durationSec: 200,
      audio128: 'audio/brand-new-song.mp3',
      audio320: 'audio/brand-new-song.mp3',
      lyricsTa: [],
      lyricsEn: [],
    })
    expect(saved.slug).toBe('brand-new-song')
    const trackCalls = queryLog.filter((c) => c.table === 'tracks')
    expect(trackCalls.some((c) => c.method === 'insert')).toBe(true)
    expect(trackCalls.some((c) => c.method === 'upsert')).toBe(false)
  })

  it('a slug collision (23505) fails loudly instead of overwriting the existing track', async () => {
    tableResults.set('tracks', {
      data: null,
      error: {
        code: '23505',
        message: 'duplicate key value violates unique constraint "tracks_slug_key"',
      },
    })
    await expect(
      saveTrackToSupabase({
        titleEn: 'Marakka Mudiyuma',
        artistId: ARTIST_UUID,
        status: 'draft',
        durationSec: 200,
        audio128: 'audio/marakka-mudiyuma.mp3',
        audio320: 'audio/marakka-mudiyuma.mp3',
        lyricsTa: [],
        lyricsEn: [],
      }),
    ).rejects.toThrow(
      'A track with this title already exists (slug "marakka-mudiyuma"). Change the title or edit the existing track instead of creating a new one.',
    )
  })

  it('a non-23505 insert error is re-thrown unchanged', async () => {
    tableResults.set('tracks', {
      data: null,
      error: { code: '42501', message: 'permission denied for table tracks' },
    })
    await expect(
      saveTrackToSupabase({
        titleEn: 'Blocked Song',
        artistId: ARTIST_UUID,
        status: 'draft',
        durationSec: 200,
        audio128: 'audio/blocked-song.mp3',
        audio320: 'audio/blocked-song.mp3',
        lyricsTa: [],
        lyricsEn: [],
      }),
    ).rejects.toThrow('permission denied for table tracks')
  })
})

describe('M3 — lyrics save failure is reported, not swallowed', () => {
  beforeEach(() => {
    tableResults.clear()
  })

  it('saveLyricsToSupabase throws when the empty-lines delete fails', async () => {
    tableResults.set('lyrics', {
      data: null,
      error: { message: 'new row violates row-level security policy' },
    })
    await expect(
      saveLyricsToSupabase('22222222-3333-4444-5555-666666666666', { ta: [], en: [] }),
    ).rejects.toMatchObject({ message: expect.stringContaining('row-level security') })
  })

  it('saveTrackToSupabase returns lyricsOk:false when the lyrics write fails', async () => {
    const savedRow = {
      id: '22222222-3333-4444-5555-666666666666',
      slug: 'lyrics-fail',
      title_en: 'Lyrics Fail',
      title_ta: null,
      artist_id: ARTIST_UUID,
      album_id: null,
      composer: null,
      lyricist: null,
      genre: 'Melody',
      language: 'Tamil',
      duration_sec: 200,
      audio_128_url: null,
      audio_320_url: null,
      cover_url: null,
      status: 'draft',
      plays: 0,
      release_date: null,
      hook_start_sec: 0,
      hook_duration_sec: 30,
      description: null,
      story: null,
      scheduled_at: null,
    }
    tableResults.set('tracks', { data: savedRow, error: null })
    tableResults.set('lyrics', {
      data: null,
      error: { message: 'new row violates row-level security policy' },
    })
    const saved = await saveTrackToSupabase(
      {
        titleEn: 'Lyrics Fail',
        artistId: ARTIST_UUID,
        status: 'draft',
        durationSec: 200,
        lyricsTa: ['line one'],
        lyricsEn: [],
      },
      // H2 (review fix 10 Dec 2026): lyrics are written only on request.
      { writeLyrics: true },
    )
    expect(saved.lyricsOk).toBe(false)
    expect(saved.lyricsError).toMatch(/row-level security/)
    // The track itself still saved — the caller shows a warning, not a failure.
    expect(saved.slug).toBe('lyrics-fail')
  })
})

describe('M6 — comma-safe title resolution', () => {
  const albums = [
    { id: 'a1', title_en: 'Love, Devotional', title_ta: '' },
    { id: 'a2', title_en: 'Melody', title_ta: 'மெலடி' },
  ]

  it('matches a title containing a comma on either field', () => {
    expect(matchRowByFields(albums, 'Love, Devotional', ['title_en', 'title_ta'])?.id).toBe('a1')
    expect(matchRowByFields(albums, 'மெலடி', ['title_en', 'title_ta'])?.id).toBe('a2')
  })

  it('returns null for no match and for empty input', () => {
    expect(matchRowByFields(albums, 'No Such Album', ['title_en', 'title_ta'])).toBeNull()
    expect(matchRowByFields(albums, '', ['title_en', 'title_ta'])).toBeNull()
    expect(matchRowByFields([], 'Melody', ['title_en', 'title_ta'])).toBeNull()
  })
})

describe('L6 — upload validation', () => {
  it('rejects a non-audio file for audio upload', () => {
    expect(() => validateAudioFile({ name: 'notes.txt', type: 'text/plain', size: 100 })).toThrow(
      'Please choose an audio file',
    )
  })

  it('rejects an oversized audio file', () => {
    expect(() =>
      validateAudioFile({ name: 'song.mp3', type: 'audio/mpeg', size: 26 * 1024 * 1024 }),
    ).toThrow(/too large/)
  })

  it('accepts a valid mp3 and rejects a non-image cover', () => {
    expect(validateAudioFile({ name: 'song.mp3', type: 'audio/mpeg', size: 1024 })).toBeTruthy()
    expect(() => validateCoverFile({ name: 'doc.pdf', type: 'application/pdf', size: 100 })).toThrow(
      'Please choose an image file',
    )
    expect(() =>
      validateCoverFile({ name: 'big.jpg', type: 'image/jpeg', size: 11 * 1024 * 1024 }),
    ).toThrow(/too large/)
  })
})

// ---------------------------------------------------------------------------
// Area C-ADMIN fix pass (28 Nov 2026): C3 row checks, C5 membership,
// C6 timeouts, C7 draft audio keep, pasted-report C4 artist cascade.
// ---------------------------------------------------------------------------

const SAVED_ROW = {
  id: TRACK_UUID,
  slug: 'test-track',
  title_en: 'Test Track',
  title_ta: null,
  artist_id: ARTIST_UUID,
  album_id: null,
  composer: null,
  lyricist: null,
  genre: 'Melody',
  language: 'Tamil',
  duration_sec: 200,
  audio_128_url: 'audio/test-track.mp3',
  audio_320_url: 'audio/test-track.mp3',
  cover_url: null,
  status: 'draft',
  plays: 0,
  release_date: null,
  hook_start_sec: 0,
  hook_duration_sec: 30,
  description: null,
  story: null,
  scheduled_at: null,
}

function resetAdminMocks() {
  tableResults.clear()
  queryLog.length = 0
  logCalls.length = 0
  storageState.uploadImpl = async () => ({ error: null })
  storageState.buckets.length = 0
}

describe('C3 — row-count checks: never report success for a 0-row write', () => {
  beforeEach(resetAdminMocks)

  it('deleteTrack throws the no-rows error when RLS blocks the delete (0 rows)', async () => {
    tableResults.set('tracks', { data: [], error: null })
    await expect(deleteTrackFromSupabase({ slug: 'gone', id: 'gone' })).rejects.toThrow(
      NO_ROWS_ERROR,
    )
  })

  it('deleteTrack succeeds when the delete returns the row', async () => {
    tableResults.set('tracks', { data: [{ id: TRACK_UUID }], error: null })
    await expect(deleteTrackFromSupabase({ slug: 'test-track', id: 'test-track' })).resolves
      .toBeUndefined()
  })

  it('track update maps a PGRST116 (0 rows) to the no-rows error, not a cryptic code', async () => {
    tableResults.set('tracks', {
      data: null,
      error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' },
    })
    await expect(
      saveTrackToSupabase({
        id: TRACK_UUID,
        slug: 'test-track',
        titleEn: 'Test Track',
        artistId: ARTIST_UUID,
        status: 'draft',
        durationSec: 200,
        audio128: 'audio/test-track.mp3',
        audio320: 'audio/test-track.mp3',
        lyricsTa: [],
        lyricsEn: [],
      }),
    ).rejects.toThrow(NO_ROWS_ERROR)
  })

  it('a non-PGRST116 error is re-thrown unchanged', async () => {
    tableResults.set('tracks', {
      data: null,
      error: { code: '23505', message: 'duplicate key value' },
    })
    await expect(
      saveTrackToSupabase({
        id: TRACK_UUID,
        slug: 'test-track',
        titleEn: 'Test Track',
        artistId: ARTIST_UUID,
        status: 'draft',
        durationSec: 200,
        audio128: 'audio/test-track.mp3',
        audio320: 'audio/test-track.mp3',
        lyricsTa: [],
        lyricsEn: [],
      }),
    ).rejects.toMatchObject({ message: 'duplicate key value' })
  })
})

describe('C6 — upload timeouts (storage-js has no AbortSignal)', () => {
  beforeEach(resetAdminMocks)
  afterEach(() => {
    vi.useRealTimers()
    storageState.uploadImpl = async () => ({ error: null })
  })

  it('withTimeout resolves a fast promise', async () => {
    await expect(withTimeout(Promise.resolve('ok'), 1000, 'Op')).resolves.toBe('ok')
  })

  it('withTimeout rejects with a timeout error when the promise hangs', async () => {
    vi.useFakeTimers()
    try {
      const p = withTimeout(new Promise(() => {}), 5000, 'Test op')
      const assertion = expect(p).rejects.toThrow('Test op timed out after 5 seconds')
      await vi.advanceTimersByTimeAsync(5001)
      await assertion
    } finally {
      vi.useRealTimers()
    }
  })

  it('uploadCover rejects (never hangs) when the storage upload never returns', async () => {
    vi.useFakeTimers()
    try {
      storageState.uploadImpl = () => new Promise(() => {})
      const p = uploadCover({ name: 'c.jpg', type: 'image/jpeg', size: 100 }, 'slug')
      const assertion = expect(p).rejects.toThrow('Cover upload timed out')
      await vi.advanceTimersByTimeAsync(UPLOAD_TIMEOUT_MS + 1000)
      await assertion
    } finally {
      vi.useRealTimers()
      storageState.uploadImpl = async () => ({ error: null })
    }
  })

  it('cover downscale falls back to the original file in node (no document/createImageBitmap)', async () => {
    const upload = vi.fn(async () => ({ error: null }))
    storageState.uploadImpl = upload
    const url = await uploadCover({ name: 'big.png', type: 'image/png', size: 100 }, 'my-slug')
    expect(url).toBe('https://cdn.example/covers/x.webp')
    expect(upload).toHaveBeenCalledTimes(1)
    // The ORIGINAL file was uploaded (name unchanged) — downscale
    // returned null because document is undefined in node.
    expect(upload.mock.calls[0][1].name).toBe('big.png')
  })
})

describe('C5 — album save never wipes membership from an unloaded list', () => {
  beforeEach(resetAdminMocks)

  it('refuses to save when trackIdsLoaded is false', async () => {
    await expect(
      saveAlbumToSupabase(
        { titleEn: 'New Album', artistId: ARTIST_UUID },
        { trackIds: [], trackIdsLoaded: false },
      ),
    ).rejects.toThrow('Track list is not loaded yet')
  })

  it('inserts the album and syncs membership for the listed tracks', async () => {
    tableResults.set('albums', { data: { id: ALBUM_UUID }, error: null })
    // Current members query (empty) then the membership update.
    tableResults.set('tracks', [
      { data: [], error: null },
      { data: [{ id: TRACK_UUID }], error: null },
    ])
    const saved = await saveAlbumToSupabase(
      { titleEn: 'New Album', artistId: ARTIST_UUID, status: 'published' },
      { trackIds: [TRACK_UUID], trackIdsLoaded: true },
    )
    expect(saved.id).toBe(ALBUM_UUID)
    expect(saved.droppedTrackIds).toEqual([])
    // The membership update ran against the track (album_id set).
    const updates = queryLog.filter((c) => c.table === 'tracks' && c.method === 'update')
    expect(updates.length).toBe(1)
  })

  it('syncs membership in batched .in() updates, not one per track (N+1 gate)', async () => {
    const t2 = '22222222-3333-4444-5555-666666666667'
    const t3 = '22222222-3333-4444-5555-666666666668'
    const old = '22222222-3333-4444-5555-666666666669'
    tableResults.set('albums', { data: { id: ALBUM_UUID }, error: null })
    tableResults.set('tracks', [
      { data: [{ id: old }, { id: TRACK_UUID }], error: null },
      { data: [{ id: old }], error: null },
      { data: [{ id: TRACK_UUID }, { id: t2 }, { id: t3 }], error: null },
    ])
    const saved = await saveAlbumToSupabase(
      { titleEn: 'Batch Album', artistId: ARTIST_UUID, status: 'published' },
      { trackIds: [TRACK_UUID, t2, t3], trackIdsLoaded: true },
    )
    expect(saved.id).toBe(ALBUM_UUID)
    const updates = queryLog.filter((c) => c.table === 'tracks' && c.method === 'update')
    // One unassign batch + one assign batch for 4 membership changes.
    expect(updates.length).toBe(2)
    const inCalls = queryLog.filter((c) => c.table === 'tracks' && c.method === 'in')
    expect(inCalls.map((c) => c.args)).toEqual([
      ['id', [old]],
      ['id', [TRACK_UUID, t2, t3]],
    ])
  })

  it('fails instead of silently reassigning to the first artist alphabetically (M30)', async () => {
    tableResults.set('artists', { data: null, error: null })
    await expect(
      saveAlbumToSupabase(
        { titleEn: 'No Artist Album', artist: 'Nandha Music' },
        { trackIds: [], trackIdsLoaded: true },
      ),
    ).rejects.toThrow('Artist not found in Supabase')
  })

  it('requires a title (M30)', async () => {
    await expect(
      saveAlbumToSupabase({ titleEn: '  ', artistId: ARTIST_UUID }, { trackIdsLoaded: true }),
    ).rejects.toThrow('An album title is required.')
  })
})

describe('Pasted-report C4 — artist delete counts dependents first', () => {
  beforeEach(resetAdminMocks)

  it('countArtistDependents returns album + track counts', async () => {
    tableResults.set('albums', { data: [{ id: 'a1' }], error: null })
    tableResults.set('tracks', { data: [{ id: 't1' }, { id: 't2' }], error: null })
    await expect(countArtistDependents({ id: ARTIST_UUID })).resolves.toEqual({
      artistId: ARTIST_UUID,
      albums: 1,
      tracks: 2,
    })
  })

  it('blocks the delete with the counts unless the cascade is confirmed', async () => {
    tableResults.set('albums', { data: [{ id: 'a1' }], error: null })
    tableResults.set('tracks', { data: [{ id: 't1' }], error: null })
    await expect(deleteArtistFromSupabase({ id: ARTIST_UUID })).rejects.toThrow(
      /1 album\(s\) and 1 track\(s\)/,
    )
  })

  it('deletes when confirmCascade is passed and the row is returned', async () => {
    tableResults.set('albums', { data: [{ id: 'a1' }], error: null })
    tableResults.set('tracks', { data: [{ id: 't1' }], error: null })
    tableResults.set('artists', { data: [{ id: ARTIST_UUID }], error: null })
    await expect(
      deleteArtistFromSupabase({ id: ARTIST_UUID }, { confirmCascade: true }),
    ).resolves.toBeUndefined()
  })

  it('an artist with no dependents deletes without confirmation', async () => {
    tableResults.set('albums', { data: [], error: null })
    tableResults.set('tracks', { data: [], error: null })
    tableResults.set('artists', { data: [{ id: ARTIST_UUID }], error: null })
    await expect(deleteArtistFromSupabase({ id: ARTIST_UUID })).resolves.toBeUndefined()
  })
})

describe('C5 — playlist save inserts before deleting (never delete-all-then-insert)', () => {
  beforeEach(resetAdminMocks)

  it('refuses to save when trackIdsLoaded is false', async () => {
    await expect(
      savePlaylistToSupabase(
        { id: PLAYLIST_UUID, titleEn: 'Mix' },
        { trackIds: [], trackIdsLoaded: false },
      ),
    ).rejects.toThrow('Track list is not loaded yet')
  })

  it('upserts the wanted rows BEFORE deleting the removed ones', async () => {
    const OLD_UUID = '55555555-6666-7777-8888-999999999999'
    const T1_UUID = '66666666-7777-8888-9999-000000000000'
    const T2_UUID = '77777777-8888-9999-0000-111111111111'
    tableResults.set('playlists', { data: { id: PLAYLIST_UUID }, error: null })
    // Current members, then the upsert result, then the delete result.
    tableResults.set('playlist_tracks', [
      { data: [{ track_id: OLD_UUID }, { track_id: T1_UUID }], error: null },
      { data: [{ track_id: T1_UUID }, { track_id: T2_UUID }], error: null },
      { data: [{ track_id: OLD_UUID }], error: null },
    ])
    const saved = await savePlaylistToSupabase(
      { id: PLAYLIST_UUID, titleEn: 'Mix' },
      { trackIds: [T1_UUID, T2_UUID], trackIdsLoaded: true },
    )
    expect(saved.id).toBe(PLAYLIST_UUID)
    expect(saved.droppedTrackIds).toEqual([])
    const playlistCalls = queryLog.filter((c) => c.table === 'playlist_tracks')
    const upsertIdx = playlistCalls.findIndex((c) => c.method === 'upsert')
    const deleteIdx = playlistCalls.findIndex((c) => c.method === 'delete')
    expect(upsertIdx).toBeGreaterThanOrEqual(0)
    expect(deleteIdx).toBeGreaterThanOrEqual(0)
    expect(upsertIdx).toBeLessThan(deleteIdx)
    // The upsert carried positions for the wanted rows.
    const upsertArgs = playlistCalls[upsertIdx].args[0]
    expect(upsertArgs).toEqual([
      { playlist_id: PLAYLIST_UUID, track_id: T1_UUID, position: 0 },
      { playlist_id: PLAYLIST_UUID, track_id: T2_UUID, position: 1 },
    ])
    // The delete removed only the old row.
    const deleteInArgs = playlistCalls
      .filter((c) => c.method === 'in')
      .map((c) => c.args)
    expect(deleteInArgs).toContainEqual(['track_id', [OLD_UUID]])
  })
})

describe('C7 — draft save keeps existing audio when the payload has a local path', () => {
  beforeEach(resetAdminMocks)

  it('a /assets/ audio path means "keep", not null', async () => {
    // fetchExistingAudioUrls (maybeSingle) then the track update.
    tableResults.set('tracks', [
      { data: { audio_128_url: 'audio/keep.mp3', audio_320_url: 'audio/keep.mp3' }, error: null },
      { data: { ...SAVED_ROW, slug: 'keep-audio', audio_128_url: 'audio/keep.mp3', audio_320_url: 'audio/keep.mp3' }, error: null },
    ])
    tableResults.set('lyrics', { data: null, error: null })
    const saved = await saveTrackToSupabase({
      id: TRACK_UUID,
      slug: 'keep-audio',
      titleEn: 'Keep Audio',
      artistId: ARTIST_UUID,
      status: 'draft',
      durationSec: 200,
      audio128: '/assets/keep-audio.mp3',
      audio320: '/assets/keep-audio.mp3',
      lyricsTa: [],
      lyricsEn: [],
    })
    expect(saved.audio128).toBe('audio/keep.mp3')
    expect(saved.audio320).toBe('audio/keep.mp3')
  })
})

describe('Item #14 — admin writes are audit-logged (best-effort, after the write)', () => {
  beforeEach(resetAdminMocks)

  const publishedRow = {
    id: TRACK_UUID,
    slug: 'audit-track',
    title_en: 'Audit Track',
    title_ta: null,
    artist_id: ARTIST_UUID,
    album_id: null,
    composer: null,
    lyricist: null,
    genre: 'Melody',
    language: 'Tamil',
    duration_sec: 200,
    audio_128_url: 'audio/audit-track.mp3',
    audio_320_url: 'audio/audit-track.mp3',
    cover_url: null,
    status: 'published',
    plays: 0,
    release_date: null,
    hook_start_sec: 0,
    hook_duration_sec: 30,
    description: null,
    story: null,
    scheduled_at: null,
  }

  it('a published track save logs track.publish (not track.create/update)', async () => {
    tableResults.set('tracks', { data: publishedRow, error: null })
    tableResults.set('lyrics', { data: null, error: null })
    await saveTrackToSupabase({
      titleEn: 'Audit Track',
      artistId: ARTIST_UUID,
      status: 'published',
      durationSec: 200,
      audio128: 'audio/audit-track.mp3',
      audio320: 'audio/audit-track.mp3',
      lyricsTa: [],
      lyricsEn: [],
    })
    expect(logCalls).toContainEqual([
      'track.publish',
      'track',
      TRACK_UUID,
      { slug: 'audit-track', title: 'Audit Track', status: 'published' },
    ])
  })

  it('a draft track save logs track.create + lyrics.update', async () => {
    tableResults.set('tracks', { data: { ...publishedRow, status: 'draft' }, error: null })
    tableResults.set('lyrics', { data: null, error: null })
    await saveTrackToSupabase(
      {
        titleEn: 'Audit Track',
        artistId: ARTIST_UUID,
        status: 'draft',
        durationSec: 200,
        audio128: 'audio/audit-track.mp3',
        audio320: 'audio/audit-track.mp3',
        lyricsTa: [],
        lyricsEn: [],
      },
      // H2 (review fix 10 Dec 2026): lyrics are written only on request.
      { writeLyrics: true },
    )
    expect(logCalls).toContainEqual([
      'track.create',
      'track',
      TRACK_UUID,
      { slug: 'audit-track', title: 'Audit Track', status: 'draft' },
    ])
    expect(logCalls).toContainEqual([
      'lyrics.update',
      'lyrics',
      TRACK_UUID,
      { synced: false },
    ])
  })

  it('a track delete logs track.delete', async () => {
    tableResults.set('tracks', { data: [{ id: TRACK_UUID }], error: null })
    await deleteTrackFromSupabase({ slug: 'audit-track', id: 'audit-track' })
    expect(logCalls).toContainEqual([
      'track.delete',
      'track',
      'audit-track',
      { slug: 'audit-track' },
    ])
  })

  it('an album save logs album.create', async () => {
    tableResults.set('albums', { data: { id: ALBUM_UUID }, error: null })
    tableResults.set('tracks', [
      { data: [], error: null },
      { data: [{ id: TRACK_UUID }], error: null },
    ])
    await saveAlbumToSupabase(
      { titleEn: 'New Album', artistId: ARTIST_UUID, status: 'published' },
      { trackIds: [TRACK_UUID], trackIdsLoaded: true },
    )
    expect(logCalls).toContainEqual([
      'album.create',
      'album',
      ALBUM_UUID,
      { title: 'New Album', status: 'published' },
    ])
  })

  it('a failed save logs nothing', async () => {
    await expect(
      saveTrackToSupabase({
        titleEn: 'No Audio Song',
        artistId: ARTIST_UUID,
        status: 'published',
        durationSec: 200,
      }),
    ).rejects.toThrow('Add an audio file before publishing')
    expect(logCalls).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// Admin review fixes (10 Dec 2026): H1, H2, M1, M2, M8.
// ---------------------------------------------------------------------------
const AUDIO_FILE = { name: 'song.mp3', type: 'audio/mpeg', size: 1024 }

describe('H1 — a new track never uploads over an existing slug', () => {
  beforeEach(resetAdminMocks)

  it('throws the duplicate error BEFORE any upload when the slug is taken', async () => {
    const upload = vi.fn(async () => ({ error: null }))
    storageState.uploadImpl = upload
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    try {
      // The slug pre-check finds the existing track.
      tableResults.set('tracks', { data: { id: TRACK_UUID }, error: null })
      await expect(
        saveTrackToSupabase(
          { titleEn: 'Marakka Mudiyuma', artistId: ARTIST_UUID, status: 'draft', durationSec: 200 },
          { audioFile: AUDIO_FILE },
        ),
      ).rejects.toThrow('A track with this title already exists (slug "marakka-mudiyuma")')
      expect(upload).not.toHaveBeenCalled()
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(queryLog.some((c) => c.table === 'tracks' && c.method === 'insert')).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('a failed slug check stops the save instead of uploading blind', async () => {
    const upload = vi.fn(async () => ({ error: null }))
    storageState.uploadImpl = upload
    tableResults.set('tracks', { data: null, error: { code: '500', message: 'db down' } })
    await expect(
      saveTrackToSupabase(
        { titleEn: 'New Song', artistId: ARTIST_UUID, status: 'draft', durationSec: 200 },
        { audioFile: AUDIO_FILE },
      ),
    ).rejects.toMatchObject({ message: 'db down' })
    expect(upload).not.toHaveBeenCalled()
  })
})

describe('H2 — status-only / metadata saves never touch the lyrics rows', () => {
  beforeEach(resetAdminMocks)

  it('a save without writeLyrics makes no lyrics query and logs no lyrics.update', async () => {
    tableResults.set('tracks', [
      { data: { ...SAVED_ROW, status: 'draft', review_status: 'approved' }, error: null },
      { data: { ...SAVED_ROW, status: 'draft' }, error: null },
    ])
    const saved = await saveTrackToSupabase({
      id: TRACK_UUID,
      dbId: TRACK_UUID,
      slug: 'test-track',
      titleEn: 'Test Track',
      artistId: ARTIST_UUID,
      status: 'draft',
      durationSec: 200,
      audio128: 'audio/test-track.mp3',
      audio320: 'audio/test-track.mp3',
      // A failed lyrics read comes back empty — must NOT delete.
      lyricsTa: [],
      lyricsEn: [],
    })
    expect(saved.lyricsOk).toBe(true)
    expect(queryLog.some((c) => c.table === 'lyrics')).toBe(false)
    expect(logCalls.some((c) => c[0] === 'lyrics.update')).toBe(false)
  })
})

describe('M1 — synced lyrics keep Tamil/English paired by line index', () => {
  beforeEach(resetAdminMocks)

  it('keeps one-language lines in both rows and drops only lines empty in both', async () => {
    tableResults.set('lyrics', { data: [{ track_id: TRACK_UUID }], error: null })
    await saveLyricsToSupabase(TRACK_UUID, {
      lines: [
        { time: '00:01', ta: 'ஒன்று', en: '' },
        { time: '00:05', ta: '', en: 'Two' },
        { time: '00:09', ta: '', en: '' },
        { time: '00:12', ta: 'மூன்று', en: 'Three' },
      ],
      synced: true,
    })
    const upserts = queryLog.filter((c) => c.table === 'lyrics' && c.method === 'upsert')
    expect(upserts).toHaveLength(2)
    const byLang = Object.fromEntries(upserts.map((c) => [c.args[0].lang, c.args[0].lines]))
    expect(byLang.ta.map((l) => l.text)).toEqual(['ஒன்று', '', 'மூன்று'])
    expect(byLang.en.map((l) => l.text)).toEqual(['', 'Two', 'Three'])
    expect(byLang.en.map((l) => l.startSec)).toEqual([1, 5, 12])
    expect(queryLog.some((c) => c.table === 'lyrics' && c.method === 'delete')).toBe(false)
  })
})

describe('M2 — a pending/rejected submission cannot be published', () => {
  beforeEach(resetAdminMocks)

  it('refuses to publish an edit whose STORED review_status is pending (no update runs)', async () => {
    tableResults.set('tracks', [
      { data: { ...SAVED_ROW, status: 'draft', review_status: 'pending' }, error: null },
      { data: { ...SAVED_ROW, status: 'published' }, error: null },
    ])
    await expect(
      saveTrackToSupabase({
        id: TRACK_UUID,
        dbId: TRACK_UUID,
        slug: 'test-track',
        titleEn: 'Test Track',
        artistId: ARTIST_UUID,
        status: 'published',
        // Stale list row says approved — the stored value wins.
        reviewStatus: 'approved',
        durationSec: 200,
        audio128: 'audio/test-track.mp3',
        audio320: 'audio/test-track.mp3',
      }),
    ).rejects.toThrow(/not been approved/)
    expect(queryLog.some((c) => c.table === 'tracks' && c.method === 'update')).toBe(false)
    expect(logCalls).toHaveLength(0)
  })

  it('refuses to schedule a rejected submission from the payload status', async () => {
    tableResults.set('tracks', { data: null, error: null })
    await expect(
      saveTrackToSupabase({
        titleEn: 'Rejected Song',
        artistId: ARTIST_UUID,
        status: 'scheduled',
        reviewStatus: 'rejected',
        durationSec: 200,
        audio128: 'audio/rejected-song.mp3',
        audio320: 'audio/rejected-song.mp3',
      }),
    ).rejects.toThrow(/not been approved/)
  })
})

describe('M8 — publish/unpublish are logged only on a real status change', () => {
  beforeEach(resetAdminMocks)

  const editPayload = (status) => ({
    id: TRACK_UUID,
    dbId: TRACK_UUID,
    slug: 'test-track',
    titleEn: 'Test Track',
    artistId: ARTIST_UUID,
    status,
    durationSec: 200,
    audio128: 'audio/test-track.mp3',
    audio320: 'audio/test-track.mp3',
  })

  it('editing an already-published track logs track.update, not track.publish', async () => {
    tableResults.set('tracks', [
      { data: { ...SAVED_ROW, status: 'published', review_status: 'approved' }, error: null },
      { data: { ...SAVED_ROW, status: 'published' }, error: null },
    ])
    await saveTrackToSupabase(editPayload('published'))
    expect(logCalls.map((c) => c[0])).toEqual(['track.update'])
  })

  it('draft -> published logs track.publish', async () => {
    tableResults.set('tracks', [
      { data: { ...SAVED_ROW, status: 'draft', review_status: 'approved' }, error: null },
      { data: { ...SAVED_ROW, status: 'published' }, error: null },
    ])
    await saveTrackToSupabase(editPayload('published'))
    expect(logCalls.map((c) => c[0])).toEqual(['track.publish'])
  })

  it('published -> draft logs an unpublish event with the previous status', async () => {
    tableResults.set('tracks', [
      { data: { ...SAVED_ROW, status: 'published', review_status: 'approved' }, error: null },
      { data: { ...SAVED_ROW, status: 'draft' }, error: null },
    ])
    await saveTrackToSupabase(editPayload('draft'))
    expect(logCalls).toContainEqual([
      'track.update',
      'track',
      TRACK_UUID,
      { slug: 'test-track', title: 'Test Track', status: 'draft', event: 'unpublish', previous_status: 'published' },
    ])
  })
})

// ---------------------------------------------------------------------------
// P1-3 (10 Dec 2026): guest 5 s preview clip, cut in the admin browser
// and uploaded to previews/<slug>-preview.mp3 (Tigris "preview" kind,
// or the public Supabase "previews" bucket during migration).
// ---------------------------------------------------------------------------
// 300 synthetic MPEG-1 Layer III 128 kbps / 44.1 kHz frames (417/418 B).
function mp3Bytes(frameCount = 300) {
  const parts = []
  for (let i = 0; i < frameCount; i++) {
    const padded = i % 2 === 1
    const frame = new Uint8Array(padded ? 418 : 417)
    frame.set([0xff, 0xfb, padded ? 0x92 : 0x90, 0x64])
    parts.push(frame)
  }
  return parts
}
function audioBlob(type = 'audio/mpeg', name = 'song.mp3') {
  return Object.assign(new Blob(mp3Bytes(), { type }), { name })
}

// fetch stub for get-audio-url: `grants` maps "<action>:<kind>" to the
// JSON answer; a PUT (direct Tigris upload) answers ok. Every call is
// recorded with its parsed JSON body.
function stubAudioFunction(grants) {
  const calls = []
  vi.stubGlobal('fetch', vi.fn(async (url, opts = {}) => {
    if (opts.method === 'PUT') {
      calls.push({ url, method: 'PUT' })
      return { ok: true, status: 200, json: async () => ({}) }
    }
    const body = JSON.parse(opts.body)
    calls.push({ url, method: 'POST', body })
    const answer = grants[`${body.action}:${body.kind}`]
    if (!answer) return { ok: false, status: 403, json: async () => ({ error: 'forbidden' }) }
    if (answer.status) return { ok: false, status: answer.status, json: async () => ({}) }
    return { ok: true, status: 200, json: async () => answer }
  }))
  return calls
}

describe('P1-3 — uploadPreviewClip stores the clip where get-audio-url reads it', () => {
  const realUrl = config.supabaseUrl
  beforeEach(() => {
    resetAdminMocks()
    config.supabaseUrl = 'https://example.supabase.co'
  })
  afterEach(() => {
    config.supabaseUrl = realUrl
    vi.unstubAllGlobals()
  })

  it('Tigris: upload-url kind "preview" (with trackId) -> signed PUT -> verify', async () => {
    const calls = stubAudioFunction({
      'upload-url:preview': {
        provider: 'tigris',
        path: 'previews/test-track-preview.mp3',
        url: 'https://nandha-music-audio.t3.tigrisfiles.io/previews/test-track-preview.mp3?sig',
        contentType: 'audio/mpeg',
      },
      'verify-upload:preview': { ok: true, path: 'previews/test-track-preview.mp3' },
    })
    const clip = new Blob([new Uint8Array([0xff, 0xfb, 0x90, 0x64])], { type: 'audio/mpeg' })
    const path = await uploadPreviewClip(clip, 'test-track', TRACK_UUID)
    expect(path).toBe('previews/test-track-preview.mp3')
    expect(calls.map((c) => c.method)).toEqual(['POST', 'PUT', 'POST'])
    expect(calls[0].body).toMatchObject({
      action: 'upload-url',
      kind: 'preview',
      slug: 'test-track',
      size: 4,
      contentType: 'audio/mpeg',
      trackId: TRACK_UUID,
    })
    expect(calls[1].url).toContain('/previews/test-track-preview.mp3')
    expect(storageState.buckets).toEqual([])
  })

  it('Supabase fallback: upserts <slug>-preview.mp3 into the public "previews" bucket', async () => {
    stubAudioFunction({
      'upload-url:preview': { provider: 'supabase', path: 'previews/test-track-preview.mp3' },
    })
    const upload = vi.fn(async () => ({ error: null }))
    storageState.uploadImpl = upload
    const clip = new Blob([new Uint8Array([0xff, 0xfb, 0x90, 0x64])], { type: 'audio/mpeg' })
    const path = await uploadPreviewClip(clip, 'test-track', TRACK_UUID)
    expect(path).toBe('previews/test-track-preview.mp3')
    expect(storageState.buckets).toEqual(['previews'])
    expect(upload.mock.calls[0][0]).toBe('test-track-preview.mp3')
    expect(upload.mock.calls[0][2]).toEqual({ upsert: true, contentType: 'audio/mpeg' })
  })

  it('refuses an empty or > 1 MB clip before any request', async () => {
    const calls = stubAudioFunction({})
    await expect(uploadPreviewClip(new Blob([]), 'test-track', TRACK_UUID)).rejects.toThrow()
    await expect(
      uploadPreviewClip(new Blob([new Uint8Array(1024 * 1024 + 1)], { type: 'audio/mpeg' }), 'test-track', TRACK_UUID),
    ).rejects.toThrow(/too large/)
    expect(calls).toEqual([])
  })
})

describe('P1-3 — saveTrackToSupabase creates the guest preview clip best-effort', () => {
  const realUrl = config.supabaseUrl
  beforeEach(() => {
    resetAdminMocks()
    config.supabaseUrl = 'https://example.supabase.co'
  })
  afterEach(() => {
    config.supabaseUrl = realUrl
    vi.unstubAllGlobals()
  })

  const editPayload = {
    id: TRACK_UUID,
    dbId: TRACK_UUID,
    slug: 'test-track',
    titleEn: 'Test Track',
    artistId: ARTIST_UUID,
    status: 'draft',
    durationSec: 200,
  }
  const editRows = () => [
    { data: { ...SAVED_ROW, review_status: null }, error: null },
    { data: { ...SAVED_ROW }, error: null },
  ]
  const audioGrant = { provider: 'supabase', path: 'audio/test-track.mp3' }

  it('an MP3 upload cuts a 5 s clip and stores it after the row save', async () => {
    tableResults.set('tracks', editRows())
    const calls = stubAudioFunction({
      'upload-url:admin': audioGrant,
      'upload-url:preview': { provider: 'supabase', path: 'previews/test-track-preview.mp3' },
    })
    const upload = vi.fn(async () => ({ error: null }))
    storageState.uploadImpl = upload
    const saved = await saveTrackToSupabase(editPayload, { audioFile: audioBlob() })
    expect(saved.previewClipOk).toBe(true)
    expect(storageState.buckets).toEqual(['audio', 'previews'])
    const previewCall = calls.find((c) => c.body?.kind === 'preview')
    expect(previewCall.body).toMatchObject({ slug: 'test-track', trackId: TRACK_UUID, contentType: 'audio/mpeg' })
    // 192 frames reach 5 s: 96 * 417 + 96 * 418 bytes, frames only.
    expect(previewCall.body.size).toBe(96 * 417 + 96 * 418)
    const clip = upload.mock.calls[1][1]
    expect(clip.type).toBe('audio/mpeg')
    expect(clip.size).toBe(96 * 417 + 96 * 418)
    // The row was saved BEFORE the clip upload (the server needs it).
    expect(queryLog.some((c) => c.table === 'tracks' && c.method === 'update')).toBe(true)
  })

  it('a failed clip upload is reported and the track save still succeeds', async () => {
    tableResults.set('tracks', editRows())
    stubAudioFunction({ 'upload-url:admin': audioGrant, 'upload-url:preview': { status: 403 } })
    const saved = await saveTrackToSupabase(editPayload, { audioFile: audioBlob() })
    expect(saved.dbId).toBe(TRACK_UUID)
    expect(saved.previewClipOk).toBe(false)
    expect(storageState.buckets).toEqual(['audio'])
  })

  it('a non-MP3 upload saves the track but reports previewClipOk false (no clip request)', async () => {
    tableResults.set('tracks', editRows())
    const calls = stubAudioFunction({ 'upload-url:admin': audioGrant })
    const saved = await saveTrackToSupabase(editPayload, { audioFile: audioBlob('audio/wav', 'song.wav') })
    expect(saved.previewClipOk).toBe(false)
    expect(calls.some((c) => c.body?.kind === 'preview')).toBe(false)
  })

  it('a save without a new audio file backfills preview server-side (no re-upload)', async () => {
    tableResults.set('tracks', editRows())
    const calls = stubAudioFunction({})
    const saved = await saveTrackToSupabase({
      ...editPayload,
      audio128: 'audio/test-track.mp3',
      audio320: 'audio/test-track.mp3',
    })
    expect(typeof saved.previewClipOk).toBe('boolean')
    expect(calls.some((c) => c.body?.action === 'make-preview')).toBe(true)
  })
})

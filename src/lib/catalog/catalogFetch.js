// Catalog raw fetchers — Supabase only, no static fallback.
// Split from supabaseCatalog.js (item #11, 29 Nov 2026):
// verbatim move, behaviour identical.

import { supabase, isSupabaseConfigured } from '../supabase.js'
import { reportError } from '../monitoring.js'
import { setCatalogSource, fetchArtistsRows, fetchAlbumsRows } from './catalogState.js'
import { isUuid, registerTrackDbIds } from './catalogIds.js'
import { mapArtist, mapAlbum, mapTrack, mapPlaylist, filterReleased } from './catalogMappers.js'

// ---------------------------------------------------------------------------
// Raw fetchers — Supabase only. Each returns { rows, source } internally;
// the exported fetch* helpers return just the list for hook consumption.
// 28 Nov 2026: there is no static fallback any more. When the DB cannot
// be reached (or is not configured) the fetcher THROWS so React Query
// shows its error state — the pages never render the static catalog as
// if it were live data. An empty table is a legitimate empty catalog
// (rows [], source 'supabase').

// Track column lists. FULL includes the M2 columns from
// 002_gapfix_columns.sql; LEGACY is the pre-002 list. Until 002 is
// applied live, a FULL select fails with Postgres 42703 (undefined
// column) — queryTracks() retries once with LEGACY so the catalog
// keeps serving Supabase data instead of erroring. Writes do NOT
// retry: a missing column on save must fail loudly (see
// supabaseAdmin.js), never silently drop fields.
// Migration 029 (review #6): the internal review columns
// (review_note, submitted_by, reviewed_by, reviewed_at) are granted to
// neither anon (026) nor authenticated, so FULL is the public column
// list only. Admins and owner artists get the review fields from the
// tracks_review_info() RPC (attachReviewInfo below).
const TRACK_COLUMNS_FULL =
  'id, slug, title_en, title_ta, artist_id, album_id, composer, lyricist, genre, language, duration_sec, audio_128_url, audio_320_url, cover_url, status, plays, release_date, hook_start_sec, hook_duration_sec, description, story, scheduled_at, review_status'
const TRACK_COLUMNS_LEGACY =
  'id, slug, title_en, title_ta, artist_id, album_id, composer, genre, language, duration_sec, audio_128_url, audio_320_url, cover_url, status, plays, release_date'

/** Run a track query builder with the full column list, retrying once with the legacy list on 42703. */
async function queryTracks(build) {
  const first = await build(TRACK_COLUMNS_FULL)
  if (first.error?.code === '42703') {
    return build(TRACK_COLUMNS_LEGACY)
  }
  return first
}

/**
 * Migration 029: merge review_note / submitted_by / reviewed_by /
 * reviewed_at into track rows from public.tracks_review_info(), which
 * returns them only for rows the caller administers or owns (admin,
 * owner artist). Only called with a signed-in session — guests never
 * need it. Never throws: on any error the rows come back unchanged and
 * the fields stay empty. Accepts an array of rows or one row.
 */
async function attachReviewInfo(rows) {
  const list = Array.isArray(rows) ? rows : rows ? [rows] : []
  const ids = [...new Set(list.map((r) => r?.id).filter(Boolean))]
  if (ids.length === 0 || !supabase || typeof supabase.rpc !== 'function') return rows
  try {
    if (typeof supabase.auth?.getSession !== 'function') return rows
    const { data: sessionData } = await supabase.auth.getSession()
    if (!sessionData?.session?.user) return rows
    const { data, error } = await supabase.rpc('tracks_review_info', { p_tracks: ids })
    if (error || !Array.isArray(data) || data.length === 0) return rows
    const byId = new Map(data.filter((info) => info?.id).map((info) => [info.id, info]))
    const merge = (row) => {
      const info = row ? byId.get(row.id) : null
      if (!info) return row
      return {
        ...row,
        review_note: info.review_note ?? null,
        submitted_by: info.submitted_by ?? null,
        reviewed_by: info.reviewed_by ?? null,
        reviewed_at: info.reviewed_at ?? null,
      }
    }
    return Array.isArray(rows) ? rows.map(merge) : merge(rows)
  } catch {
    return rows
  }
}

const tracksRowsPromises = new Map()

export async function fetchTracksRows({ publishedOnly = true } = {}) {
  // P-H1 (full audit, batch 2): Home mounts two useTracks hooks with
  // different React Query keys (['tracks', { cache: 'home' }] and
  // ['tracks']), so both fired their own tracks query in the same
  // tick. Share the in-flight request per publishedOnly value; the
  // slot clears on settle, so a later refresh re-queries.
  const key = publishedOnly ? 'published' : 'all'
  if (!tracksRowsPromises.has(key)) {
    tracksRowsPromises.set(
      key,
      loadTracksRows({ publishedOnly }).finally(() => {
        tracksRowsPromises.delete(key)
      }),
    )
  }
  return tracksRowsPromises.get(key)
}

async function loadTracksRows({ publishedOnly = true } = {}) {
  if (!isSupabaseConfigured || !supabase) {
    setCatalogSource('error')
    throw new Error('Supabase is not configured')
  }
  const { data, error } = await queryTracks((columns) => {
    let query = supabase
      .from('tracks')
      .select(columns)
      .order('release_date', { ascending: false, nullsFirst: false })
    if (publishedOnly) query = query.eq('status', 'published')
    return query
  })
  if (error || !Array.isArray(data)) {
    if (error) {
      reportError(error, { source: 'supabaseCatalog', table: 'tracks', op: 'read' })
    }
    setCatalogSource('error')
    throw error || new Error('tracks read returned no data')
  }
  // 029: the unfiltered list feeds the admin screens and the artist's
  // My submissions — merge the review fields there (admin/owner rows
  // only). Published lists never need them.
  const rows = publishedOnly ? data : await attachReviewInfo(data)
  return { rows, source: 'supabase' }
}

/** Shared join context (artists + albums) for track/playlist mapping. */
async function fetchJoinContext() {
  const [artistsRes, albumsRes] = await Promise.all([fetchArtistsRows(), fetchAlbumsRows()])
  const artistsById = new Map()
  const albumsById = new Map()
  const artistList = (artistsRes.rows || []).map(mapArtist)
  const albumList = (albumsRes.rows || []).map((r) =>
    mapAlbum(r, new Map(artistList.map((a) => [a.id, a]))),
  )
  for (const a of artistList) artistsById.set(a.id, a)
  for (const al of albumList) albumsById.set(al.id, al)
  return { artistsById, albumsById, artistList, albumList, source: artistsRes.source }
}

// P-H1 (full audit, batch 2): fetchTracks + fetchAlbums + fetchTrack
// each built their own join context in the same tick, so the
// artists/albums rows were re-queried per caller even though the row
// cache dedupes settled reads. Share the in-flight context; the slot
// clears on settle, so a later call re-queries.
let joinContextPromise = null
function getJoinContext() {
  if (!joinContextPromise) {
    joinContextPromise = fetchJoinContext().finally(() => {
      joinContextPromise = null
    })
  }
  return joinContextPromise
}

export async function fetchArtists() {
  // P-H1: reuse the shared join context instead of a second
  // artists query — the artist list is the context's mapped list.
  const { artistList, source } = await getJoinContext()
  setCatalogSource(source)
  return artistList
}

export async function fetchAlbums() {
  // P-H1: the old code built a join context (2 queries) and then
  // fetched the albums rows AGAIN for the mapping — 3 albums-table
  // hits per Home load. The context already holds the mapped list.
  const { albumList, source } = await getJoinContext()
  setCatalogSource(source)
  return albumList
}

export async function fetchTracks({ publishedOnly = true } = {}) {
  const { artistsById, albumsById } = await getJoinContext()
  const { rows, source } = await fetchTracksRows({ publishedOnly })
  setCatalogSource(source)
  const mapped = rows.map((r) => mapTrack(r, artistsById, albumsById))
  // P2-21: a published row whose release_date / scheduled_at is still
  // in the future is not released yet — keep it out of every listener
  // list (and so out of the player queue). The unfiltered admin list
  // (publishedOnly: false) keeps it.
  const list = publishedOnly ? filterReleased(mapped) : mapped
  registerTrackDbIds(list)
  // H17: fetchTrack attached lyrics, fetchTracks did not — so the
  // player (which plays list tracks) showed "Lyrics coming soon"
  // even though the lyrics table has rows. One lyrics query for the
  // whole list; DB rows win, the lists stay empty when there are none.
  try {
    const lyricsByTrack = await fetchLyricsMap()
    for (const track of list) {
      const lyrics = lyricsByTrack.get(track.dbId)
      if (lyrics && (lyrics.ta.length > 0 || lyrics.en.length > 0)) {
        track.lyricsTa = lyrics.ta
        track.lyricsEn = lyrics.en
        track.syncedLyrics = lyrics.synced
      }
    }
  } catch {
    /* lyrics are optional — a failure leaves the lists empty */
  }
  return list
}

export async function fetchPlaylists({ admin = false } = {}) {
  if (!isSupabaseConfigured || !supabase) {
    setCatalogSource('error')
    throw new Error('Supabase is not configured')
  }
  const { artistsById, albumsById } = await getJoinContext()
  const { rows: trackRows } = await fetchTracksRows({ publishedOnly: false })
  const tracksByDbId = new Map()
  for (const r of trackRows) {
    const mapped = mapTrack(r, artistsById, albumsById)
    tracksByDbId.set(r.id, mapped)
  }
  registerTrackDbIds([...tracksByDbId.values()])
  let query = supabase
    .from('playlists')
    .select('id, title_en, title_ta, description_en, description_ta, cover_url, is_curated, playlist_tracks(track_id, position)')
    .order('created_at', { ascending: false })
  if (!admin) query = query.eq('is_curated', true)
  const { data, error } = await query
  if (error || !Array.isArray(data)) {
    if (error) {
      reportError(error, { source: 'supabaseCatalog', table: 'playlists', op: 'read' })
    }
    setCatalogSource('error')
    throw error || new Error('playlists read returned no data')
  }
  setCatalogSource('supabase')
  return data.map((row) => {
    const ordered = [...(row.playlist_tracks || [])].sort((a, b) => (a.position || 0) - (b.position || 0))
    return mapPlaylist({ ...row, playlist_tracks: ordered }, tracksByDbId, { releasedOnly: !admin })
  })
}

/**
 * Item 17: resolve an old slug through public.slug_redirects (a
 * rename keeps the old link working). Returns the track uuid, or
 * null. Never throws: before migration 013 is applied the table
 * does not exist yet, and a failed lookup must read as "no
 * redirect" (a normal 404), not an outage.
 */
export async function fetchSlugRedirect(oldSlug) {
  if (!oldSlug || !isSupabaseConfigured || !supabase) return null
  try {
    const { data, error } = await supabase
      .from('slug_redirects')
      .select('track_id')
      .eq('old_slug', String(oldSlug))
      .maybeSingle()
    if (error || !data?.track_id) return null
    return String(data.track_id)
  } catch {
    return null
  }
}

/** One track by slug (public route id) or DB uuid, with lyrics attached.
 *  Exported for tests (see fetchTrack.test.js). */
export async function fetchTrack(idOrSlug) {
  if (!idOrSlug) return null
  if (!isSupabaseConfigured || !supabase) {
    setCatalogSource('error')
    throw new Error('Supabase is not configured')
  }
  const { artistsById, albumsById } = await getJoinContext()
  let row = null
  // L2: track each query's error separately. A plain "not found" miss
  // (no row, no error) must not warn, and an error on the first query
  // must not be reported when the second query finds the row.
  let firstError = null
  let secondError = null
  const first = await queryTracks((columns) =>
    supabase
      .from('tracks')
      .select(columns)
      .eq('slug', String(idOrSlug))
      .maybeSingle(),
  )
  if (!first.error) row = first.data
  else firstError = first.error
  if (!row && isUuid(idOrSlug)) {
    const second = await queryTracks((columns) =>
      supabase
        .from('tracks')
        .select(columns)
        .eq('id', String(idOrSlug))
        .maybeSingle(),
    )
    if (!second.error) row = second.data
    else secondError = second.error
  }
  // Item 17: an old slug (renamed track) resolves through
  // slug_redirects to the track uuid, then the same id query.
  // A redirect lookup that fails (e.g. pre-013, no table) is a
  // plain miss, never an error — fetchSlugRedirect already
  // swallows it.
  if (!row && !isUuid(idOrSlug)) {
    const redirectedId = await fetchSlugRedirect(idOrSlug)
    if (redirectedId) {
      const third = await queryTracks((columns) =>
        supabase
          .from('tracks')
          .select(columns)
          .eq('id', redirectedId)
          .maybeSingle(),
      )
      if (!third.error) row = third.data
      else secondError = third.error
    }
  }
  if (!row && (firstError || secondError)) {
    const readError = firstError || secondError
    reportError(readError, { source: 'supabaseCatalog', table: 'tracks', op: 'read' })
    // M17: a query error is not a 404 — throw so React Query marks
    // the track query failed (one retry, then the error state) instead
    // of caching `undefined` as a successful result, which latched
    // the Track page on "No results found" for the 5-min staleTime
    // (live repro 28 Nov 2026: client-side nav showed the dead end
    // while the fetch was still in flight / had failed).
    throw firstError || secondError
  }
  if (!row) {
    // The DB answered and the track is simply absent (deleted) —
    // that is a 404, not an outage. Return null so the Track page
    // shows Not Found (28 Nov 2026: a deleted Vaazhvinil used to
    // render its full page from the static catalog — the fallback
    // is gone, so a deletion now shows Not Found as it should).
    setCatalogSource('supabase')
    return null
  }
  setCatalogSource('supabase')
  // 029: review fields for an admin / the owner artist (RPC, signed-in only).
  row = await attachReviewInfo(row)
  const track = mapTrack(row, artistsById, albumsById)
  registerTrackDbIds([track])
  // Lyrics (empty is fine — the lists stay empty).
  try {
    const lyrics = await fetchLyricsForTrack(row.id)
    if (lyrics.ta.length > 0 || lyrics.en.length > 0) {
      track.lyricsTa = lyrics.ta
      track.lyricsEn = lyrics.en
      track.syncedLyrics = lyrics.synced
    }
  } catch {
    /* lyrics are optional — a failure leaves the lists empty */
  }
  return track
}

/** A lyrics line's start time in seconds, or null when missing/invalid. */
function lineStartSec(line) {
  const raw = line && typeof line === 'object' ? line.startSec : null
  if (raw === null || raw === undefined || raw === '') return null
  const sec = typeof raw === 'number' ? raw : Number(raw)
  return Number.isFinite(sec) && sec >= 0 ? sec : null
}

/** A lyrics line's text ('' when missing). */
function lineText(line) {
  if (typeof line === 'string') return line
  return typeof line?.text === 'string' ? line.text : ''
}

/** Shape raw lyrics rows (one track, any langs) into { ta, en, synced }.
 * Shared with LyricsAdmin.jsx (fetchLyricsOrThrow) — the same shaping
 * used to live in both files; keep it here once. */
export function shapeLyricsRows(rows) {
  const byLang = {}
  for (const row of rows || []) {
    if (row && typeof row === 'object') byLang[row.lang] = row
  }
  const toTexts = (row) =>
    (Array.isArray(row?.lines) ? row.lines : [])
      .map(lineText)
      .filter(Boolean)
  const ta = toTexts(byLang.ta)
  const en = toTexts(byLang.en)
  let synced = null
  // 10 Dec 2026 (lyrics review): the synced shape was built from the
  // Tamil row only, keyed on the Tamil row's flag — an English-only
  // synced track (or one whose Tamil row was saved unsynced) lost
  // every timestamp. Either row's flag counts, lines pair by index
  // across both rows (saveLyricsToSupabase keeps both rows aligned),
  // and a line's time comes from whichever row carries one. A
  // non-numeric / negative startSec reads as "no time" (null), never
  // NaN.
  if (byLang.ta?.synced || byLang.en?.synced) {
    const taLines = Array.isArray(byLang.ta?.lines) ? byLang.ta.lines : []
    const enLines = Array.isArray(byLang.en?.lines) ? byLang.en.lines : []
    const count = Math.max(taLines.length, enLines.length)
    synced = []
    for (let i = 0; i < count; i += 1) {
      const taStart = lineStartSec(taLines[i])
      synced.push({
        t: taStart === null ? lineStartSec(enLines[i]) : taStart,
        ta: lineText(taLines[i]),
        en: lineText(enLines[i]) || null,
      })
    }
    synced = synced.filter((l) => l.ta || l.en)
    if (synced.length === 0) synced = null
  }
  return { ta, en, synced }
}

let lyricsMapPromise = null

/** All lyrics rows, grouped by track DB uuid — one query for fetchTracks. */
async function fetchLyricsMap() {
  // P-H1 (full audit, batch 2): the two useTracks hooks each called
  // fetchTracks in the same tick, so the lyrics table was queried
  // twice per Home load. Share the in-flight request; the slot clears
  // on settle, so a later refresh re-queries.
  if (!lyricsMapPromise) {
    lyricsMapPromise = loadLyricsMap().finally(() => {
      lyricsMapPromise = null
    })
  }
  return lyricsMapPromise
}

async function loadLyricsMap() {
  const out = new Map()
  if (!isSupabaseConfigured || !supabase) return out
  const { data, error } = await supabase
    .from('lyrics')
    .select('track_id, lang, lines, synced')
  if (error || !Array.isArray(data)) return out
  const byTrack = new Map()
  for (const row of data) {
    if (!row?.track_id) continue
    if (!byTrack.has(row.track_id)) byTrack.set(row.track_id, [])
    byTrack.get(row.track_id).push(row)
  }
  for (const [id, rows] of byTrack) out.set(id, shapeLyricsRows(rows))
  return out
}

/** Lyrics rows for a track DB uuid -> plain + synced shapes. */
export async function fetchLyricsForTrack(trackDbId) {
  const empty = { ta: [], en: [], synced: null }
  if (!trackDbId || !isSupabaseConfigured || !supabase) return empty
  const { data, error } = await supabase
    .from('lyrics')
    .select('lang, lines, synced')
    .eq('track_id', trackDbId)
  if (error || !Array.isArray(data)) return empty
  return shapeLyricsRows(data)
}

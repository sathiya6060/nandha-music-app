// Nandha Music — server-side search client (item 18, 29 Nov 2026).
//
// Search used to filter the loaded catalog in the browser
// (searchTracksIn over useTracks). That works for 4 tracks but does
// not scale, cannot rank, and cannot suggest. The Postgres side lives
// in supabase/migrations/014_search_fts.sql:
//
//   * search_tracks(p_query, p_folded, p_limit) — FTS (tsvector) +
//     trigram similarity over title/artist/album/composer/genre,
//     ranked exact > FTS > fuzzy, published rows only. A plain
//     (invoker-rights) function: RLS already limits anon to published
//     tracks, so no SECURITY DEFINER is needed — the function can
//     never see a row the caller could not read directly.
//   * search_suggestions(p_query, p_limit) — did-you-mean / popular
//     tracks for the empty state (trigram similarity, then plays).
//   * recent_searches — per-user synced recents (see below).
//
// Transliteration: Postgres has no Tamil transliterator, and the
// catalog already carries a Latin title_en for every Tamil title.
// The client sends BOTH the raw query and the folded Latin form
// (foldForSearch — the same tested fold the client matcher uses, so
// 'மலையோரம்', 'malaiyoram' and 'vaazhvinil' all fold to one string).
// The server matches the raw query against the Tamil columns and the
// folded query against the Latin columns; transliterated matches
// rank below exact ones (see 014 for the rank bands).
//
// Fallback (honest, PR #18 pattern): when the RPC is missing
// (migration 014 not applied yet — PGRST202/42883) or the call
// fails, the caller falls back to the client-side matcher over the
// loaded catalog. The fallback uses the same real catalog data, and
// the Search page says so ("on-device results") instead of
// pretending the server answered.
import { supabase, isSupabaseConfigured } from './supabase.js'
import { foldForSearch } from './searchMatch.js'
import { isReleased } from './catalog/catalogMappers.js'
import {
  addRecentSearch as addLocalRecent,
  getRecentSearches as getLocalRecents,
  removeRecentSearch as removeLocalRecent,
  clearRecentSearches as clearLocalRecents,
} from './recentSearches.js'

export const SERVER_SEARCH_LIMIT = 20
export const SERVER_SEARCH_LIMIT_MAX = 50
const SUGGESTION_CAP = 5

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v)

/** True when the error means "this RPC/table does not exist yet". */
export function isMissingFunctionError(error) {
  const code = error?.code || ''
  const message = String(error?.message || '')
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    /function .* does not exist/i.test(message) ||
    /could not find the function/i.test(message)
  )
}

/** True when the error means "this table does not exist yet" (014 not applied). */
function tableMissing(error) {
  const code = error?.code || ''
  const message = String(error?.message || '')
  return code === 'PGRST205' || code === '42P01' || /relation .* does not exist/i.test(message)
}

/**
 * RPC params for a query: the raw text (Tamil columns) and the
 * folded Latin form (Latin columns). Limit is clamped to 1..50.
 */
export function buildSearchParams(query, { limit = SERVER_SEARCH_LIMIT } = {}) {
  const q = String(query || '').trim()
  const n = Number(limit)
  const clamped = Number.isFinite(n) && n > 0
    ? Math.min(SERVER_SEARCH_LIMIT_MAX, Math.floor(n))
    : SERVER_SEARCH_LIMIT
  return { p_query: q, p_folded: foldForSearch(q), p_limit: clamped }
}

/**
 * RPC params for search_suggestions. The SQL signature is
 * search_suggestions(p_query, p_limit) — NO p_folded. PostgREST
 * resolves RPCs by named-argument set, so reusing the
 * search_tracks params here (the v1.1.6 bug) is a live 404
 * (PGRST202) on every no-result search. Keep this set exact;
 * devtoolsIssuesContract.test.js pins it to migration 014.
 */
export function buildSuggestionParams(query, { limit = SUGGESTION_CAP } = {}) {
  const q = String(query || '').trim()
  const n = Number(limit)
  const clamped = Number.isFinite(n) && n > 0
    ? Math.min(SUGGESTION_CAP, Math.floor(n))
    : SUGGESTION_CAP
  return { p_query: q, p_limit: clamped }
}

/**
 * One search_tracks / search_suggestions row -> the UI track shape
 * (same fields mapTrack in supabaseCatalog.js produces). The RPC
 * returns the artist/album NAMES (joined server-side), so there is
 * no artist/album id lookup to do here.
 */
export function mapServerTrackRow(row) {
  if (!row) return null
  return {
    id: row.slug || row.id,
    slug: row.slug || '',
    dbId: row.id || null,
    titleEn: row.title_en || '',
    titleTa: row.title_ta || '',
    artist: row.artist || '',
    album: row.album || '',
    composer: row.composer || '',
    genre: row.genre || '',
    language: row.language || 'Tamil',
    durationSec: Number(row.duration_sec) || 0,
    audio128: row.audio_128_url || null,
    audio320: row.audio_320_url || null,
    cover: row.cover_url || null,
    coverOg: row.cover_url || null,
    status: row.status || 'published',
    plays: Number(row.plays) || 0,
    releaseDate: row.release_date || null,
    rank: typeof row.rank === 'number' ? row.rank : 0,
    similarity: typeof row.similarity === 'number' ? row.similarity : 0,
  }
}

/**
 * Order RPC rows best-first. The server already ranks, but the
 * client re-sorts defensively (rank desc, then plays desc, then
 * title) so a future server change can never surface a fuzzy match
 * above an exact one.
 */
export function rankServerResults(rows) {
  // Future-dated published rows must never surface (migration 035
  // filters server-side too; this guards pre-035 servers).
  const mapped = (rows || []).map(mapServerTrackRow).filter((t) => t && t.status === 'published' && isReleased(t))
  mapped.sort((a, b) => {
    if (b.rank !== a.rank) return b.rank - a.rank
    if (b.plays !== a.plays) return b.plays - a.plays
    return String(a.titleEn || a.titleTa || '').localeCompare(String(b.titleEn || b.titleTa || ''))
  })
  return mapped
}

/**
 * Empty-state suggestions: server rows first (did-you-mean by
 * trigram similarity); when the server has none, the most-played
 * published tracks from the loaded catalog (never drafts, never
 * more than 5).
 */
export function pickSuggestions(serverRows, catalogTracks) {
  const fromServer = rankServerResults(serverRows)
  if (fromServer.length > 0) return fromServer.slice(0, SUGGESTION_CAP)
  const popular = (catalogTracks || [])
    .filter((t) => t?.status === 'published' && isReleased(t))
    .sort((a, b) => (Number(b.plays) || 0) - (Number(a.plays) || 0))
    .slice(0, SUGGESTION_CAP)
  return popular
}

/**
 * Call search_tracks. Resolves { tracks, source: 'server' }.
 * THROWS on any failure (including "function does not exist" when
 * migration 014 has not been applied yet) — the caller decides
 * whether to fall back to the client-side matcher.
 */
export async function searchTracksServer(query, { limit } = {}) {
  if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured')
  const params = buildSearchParams(query, { limit })
  if (!params.p_query) return { tracks: [], source: 'server' }
  const { data, error } = await supabase.rpc('search_tracks', params)
  if (error) throw error
  return { tracks: rankServerResults(data), source: 'server' }
}

/**
 * Call search_suggestions for the empty state. Never throws: on any
 * failure it resolves [] and the caller falls back to popular
 * tracks from the loaded catalog.
 */
export async function fetchSearchSuggestions(query, catalogTracks) {
  try {
    if (!isSupabaseConfigured || !supabase) return pickSuggestions([], catalogTracks)
    const params = buildSuggestionParams(query)
    if (!params.p_query) return pickSuggestions([], catalogTracks)
    const { data, error } = await supabase.rpc('search_suggestions', params)
    if (error) return pickSuggestions([], catalogTracks)
    return pickSuggestions(data, catalogTracks)
  } catch {
    return pickSuggestions([], catalogTracks)
  }
}

// ---------------------------------------------------------------------------
// Synced recent searches (same rules as userLibrary.js item 8):
// localStorage is always the source of truth for the UI; the remote
// is best-effort. Guests never touch the remote. If the table is
// missing (migration 014 not applied yet) remote sync switches off
// for the session and the app stays local-only. Nothing is faked.
// ---------------------------------------------------------------------------
let currentUserId = null
let remoteOff = false

/** True when the remote recents table is usable for this user now. */
export function isRecentSyncOn(user) {
  const id = user?.id || currentUserId
  return isSupabaseConfigured && Boolean(supabase) && isUuid(id) && !remoteOff
}

export function clearRecentSyncUser() {
  currentUserId = null
}

/**
 * FIX P2-3: remove/clear used to be local-only, so the next sign-in
 * merge pulled the deleted queries back from the server. Deletes now
 * write through to recent_searches (best-effort, same rules as adds).
 */
export async function removeRecentSearchSynced(query, user) {
  const next = removeLocalRecent(query)
  const q = String(query || '').trim()
  const uid = user?.id || currentUserId
  if (!q || !isRecentSyncOn(user) || !supabase) return next
  try {
    const { error } = await supabase
      .from('recent_searches')
      .delete()
      .eq('user_id', uid)
      .eq('query', q)
    if (error && tableMissing(error)) remoteOff = true
  } catch {
    /* best-effort: local already removed */
  }
  return next
}

export async function clearRecentSearchesSynced(user) {
  const next = clearLocalRecents()
  const uid = user?.id || currentUserId
  if (!isRecentSyncOn(user) || !supabase) return next
  try {
    const { error } = await supabase.from('recent_searches').delete().eq('user_id', uid)
    if (error && tableMissing(error)) remoteOff = true
  } catch {
    /* best-effort */
  }
  return next
}

/**
 * Union of local + remote recents: local first (most recent first),
 * then remote-only entries, deduped case-insensitively, max 8 —
 * the same cap recentSearches.js enforces locally.
 */
export function mergeRecentSearches(local, remote) {
  const seen = new Set()
  const out = []
  for (const q of [...(local || []), ...(remote || [])]) {
    const query = String(q || '').trim()
    if (!query) continue
    const key = query.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(query)
    if (out.length >= 8) break
  }
  return out
}

async function pullRemoteRecents(userId) {
  const { data, error } = await supabase
    .from('recent_searches')
    .select('query')
    .eq('user_id', userId)
    .order('searched_at', { ascending: false })
    .limit(8)
  if (error) throw error
  return (data || []).map((r) => r.query).filter(Boolean)
}

async function pushRemoteRecents(userId, queries) {
  if (!queries || queries.length === 0) return
  const rows = queries.map((query) => ({ user_id: userId, query }))
  const { error } = await supabase.from('recent_searches').upsert(rows, {
    onConflict: 'user_id,query',
  })
  if (error) throw error
}

/**
 * Sign-in merge (called once per sign-in from AppShell, next to
 * syncAllOnSignIn): pull the remote recents, union with local,
 * write the union back locally, push local-only entries up.
 * Best-effort — any failure leaves local recents untouched.
 */
export async function syncRecentSearchesOnSignIn(user) {
  if (!isRecentSyncOn(user) || !supabase) {
    currentUserId = null
    return { ok: false, reason: 'local-only' }
  }
  currentUserId = user.id
  try {
    const remote = await pullRemoteRecents(user.id)
    const local = getLocalRecents()
    const merged = mergeRecentSearches(local, remote)
    const localOnly = merged.filter(
      (q) => !remote.some((r) => r.toLowerCase() === q.toLowerCase()),
    )
    // Local is the source of truth: rewrite it with the union, then
    // push the entries the server has never seen. addLocalRecent
    // prepends, so feed the union in reverse to keep its order.
    for (const q of [...merged].reverse()) addLocalRecent(q)
    if (localOnly.length > 0) await pushRemoteRecents(user.id, localOnly)
    return { ok: true, merged: merged.length }
  } catch (error) {
    if (tableMissing(error)) remoteOff = true
    return { ok: false, reason: 'failed' }
  }
}

/**
 * Write-through for one settled search: local first (always), then
 * a fire-and-forget upsert when a signed-in user has sync on.
 * Returns the updated local list.
 */
export async function addRecentSearchSynced(query, user) {
  const next = addLocalRecent(query)
  const q = String(query || '').trim()
  if (!q || !isRecentSyncOn(user) || !supabase) return next
  try {
    await pushRemoteRecents(user?.id || currentUserId, [q])
  } catch (error) {
    if (tableMissing(error)) remoteOff = true
    /* best-effort: local already saved */
  }
  return next
}

// ---------------------------------------------------------------------------
// Server-side no-result log (migration 031_search_misses.sql). Fans'
// zero-result queries used to live only in the searching browser, so
// the admin never saw them. Best-effort, NEVER throws: unconfigured
// Supabase, a missing RPC (031 not applied yet) or any failure just
// resolves false. The server re-normalises, rate-limits (same query
// within 60 s ignored) and stores query text only — no user id.
// ---------------------------------------------------------------------------
export async function recordSearchMissServer(query) {
  try {
    const q = String(query || '').trim().replace(/\s+/g, ' ').toLowerCase()
    if (!q || q.length > 100) return false
    if (!isSupabaseConfigured || !supabase) return false
    const { error } = await supabase.rpc('record_search_miss', { p_query: q })
    return !error
  } catch {
    return false
  }
}

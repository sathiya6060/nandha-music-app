// Admin override store — localStorage-backed persistence for admin
// overrides (e.g. the artist photo, which has no DB column) and local
// reads (merged catalog, activity log). Site settings and the Song of
// the Day are GLOBAL since migration 034 (public.site_settings, see the
// site-settings section below); localStorage only caches them.
// Admin writes go to Supabase (src/lib/supabaseAdmin.js); only the
// artist-photo override is still written here. Overrides are merged over
// the static catalog data (src/data/catalog.js) so the shipped catalog
// is never edited.
// Every mutating helper also fires cache invalidation (static import —
// S9: the dynamic import() used to be here, but cache.js is statically
// imported elsewhere, so it split nothing).
import { invalidateTrack, invalidateHome, invalidateSearch } from './cache.js'
import { sanitizeTrackOverride, sanitizeAdminOverride } from './validateStored.js'
import { reportError } from './monitoring.js'
import { recordSearchMissServer } from './serverSearch.js'
import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase.js'
import { setSitePreviewImage } from './pageMeta.js'
import { kolkataDateKey } from './catalog/catalogMappers.js'

// A3-6 (28 Nov 2026): validate stored overrides before merging — a
// tampered stored object must not smuggle unchecked fields into a
// track/album/artist. Invalid overrides are dropped, never merged.
function cleanOverrides(all, sanitize) {
  const clean = {}
  for (const [id, over] of Object.entries(all || {})) {
    const c = sanitize(over)
    if (c) clean[id] = c
  }
  return clean
}

const KEYS = {
  tracks: 'nandha-admin-tracks',
  albums: 'nandha-admin-albums',
  artists: 'nandha-admin-artists',
  playlists: 'nandha-admin-playlists',
  lyrics: 'nandha-admin-lyrics',
  users: 'nandha-admin-users',
  activity: 'nandha-activity-log',
  siteSettings: 'nandha-site-settings',
  noResultSearches: 'nandha-no-result-searches',
  songOfDay: 'nandha-song-of-day',
}

// Status values are lowercase in the catalog ('draft' | 'scheduled' |
// 'published' | 'unlisted' | 'deleted'). Labels come from the locale
// files via these keys — components call t(STATUS_LABEL_KEYS[status]).
export const STATUS_LABEL_KEYS = {
  draft: 'admin.statusDraft',
  scheduled: 'admin.statusScheduled',
  published: 'admin.statusPublished',
  unlisted: 'admin.statusUnlisted',
  deleted: 'admin.statusDeleted',
}

export const GENRE_LABEL_KEYS = {
  Devotional: 'admin.genreDevotional',
  Love: 'admin.genreLove',
  Melody: 'admin.genreMelody',
  Siddhar: 'admin.genreSiddhar',
  Sivan: 'admin.genreSivan',
}

export function normalizeStatus(status) {
  const v = String(status || '').toLowerCase()
  return STATUS_LABEL_KEYS[v] ? v : 'draft'
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch (e) {
    // localStorage quota (e.g. large data-URL photos) — keep the app alive.
    reportError(e, { source: 'adminStore' })
  }
}

function newId(prefix = 'admin') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return `${prefix}-${crypto.randomUUID()}`
  // No randomUUID (very old browser): use the CSPRNG getRandomValues —
  // never Math.random, which Sonar S2245 flags in security contexts.
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const bytes = new Uint8Array(8)
    crypto.getRandomValues(bytes)
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
    return `${prefix}-${Date.now().toString(36)}-${hex}`
  }
  return `${prefix}-${Date.now().toString(36)}`
}

/** Best-effort cache invalidation. */
export async function invalidateCaches(trackId) {
  try {
    if (trackId && typeof invalidateTrack === 'function') {
      await invalidateTrack(trackId)
    }
    if (typeof invalidateHome === 'function') await invalidateHome()
    if (typeof invalidateSearch === 'function') await invalidateSearch()
  } catch {
    // Invalidation never blocks an admin write.
  }
}

// ---------------------------------------------------------------- tracks
export function loadAdminTracks() {
  return readJson(KEYS.tracks, {})
}

export function restoreAdminTrack(id) {
  const all = loadAdminTracks()
  const entry = all[id]
  if (!entry) return null
  if (entry._tombstone) {
    delete all[id]
  } else {
    const { deletedAt: _deletedAt, ...rest } = entry
    all[id] = { ...rest, status: rest.status === 'deleted' ? 'draft' : rest.status }
  }
  writeJson(KEYS.tracks, all)
  return all[id] || null
}

/**
 * Merge admin overrides over the static catalog tracks.
 * - Overrides replace / extend matching catalog tracks by id.
 * - Overrides with ids not in the catalog are appended (new tracks).
 * - Soft-deleted tracks are excluded unless includeDeleted is true.
 */
// Item 10 (29 Nov 2026): `overrides` is an optional 2nd param —
// admin pages pass the overrides map they hold in state, so the
// merged-list memo depends on data it actually reads instead of on
// a version counter. Null (default) keeps the old behaviour: read
// localStorage here, for the other callers.
export function getMergedTracks(baseTracks = [], overrides = null) {
  const resolved = cleanOverrides(overrides ?? loadAdminTracks(), sanitizeTrackOverride)
  const merged = []
  const seen = new Set()
  for (const base of baseTracks) {
    const over = resolved[base.id]
    if (over && over.status === 'deleted' && !over._tombstone) {
      // deleted override of a catalog track — drop it
      seen.add(base.id)
      continue
    }
    if (over && over._tombstone) {
      seen.add(base.id)
      continue
    }
    merged.push(over ? { ...base, ...over } : base)
    seen.add(base.id)
  }
  for (const [id, over] of Object.entries(resolved)) {
    if (seen.has(id)) continue
    if (over.status === 'deleted') continue
    merged.push(over)
  }
  return merged
}

// ---------------------------------------------------------------- albums
export function loadAdminAlbums() {
  return readJson(KEYS.albums, {})
}

export function getMergedAlbums(baseAlbums = [], overrides = null) {
  const resolved = cleanOverrides(overrides ?? loadAdminAlbums(), sanitizeAdminOverride)
  const merged = baseAlbums.map((a) => (resolved[a.id] ? { ...a, ...resolved[a.id] } : a))
  const baseIds = new Set(baseAlbums.map((a) => a.id))
  for (const [id, over] of Object.entries(resolved)) {
    if (!baseIds.has(id)) merged.push(over)
  }
  return merged
}

// ---------------------------------------------------------------- artists
export function loadAdminArtists() {
  return readJson(KEYS.artists, {})
}

export function saveAdminArtist(artist) {
  const all = loadAdminArtists()
  const id = artist.id || newId('artist')
  const saved = { ...artist, id, updatedAt: new Date().toISOString() }
  all[id] = saved
  writeJson(KEYS.artists, all)
  return saved
}

export function getMergedArtists(baseArtists = [], overrides = null) {
  const resolved = cleanOverrides(overrides ?? loadAdminArtists(), sanitizeAdminOverride)
  const merged = baseArtists.map((a) => (resolved[a.id] ? { ...a, ...resolved[a.id] } : a))
  const baseIds = new Set(baseArtists.map((a) => a.id))
  for (const [id, over] of Object.entries(resolved)) {
    if (!baseIds.has(id)) merged.push(over)
  }
  return merged
}

// ---------------------------------------------------------------- playlists
export function loadAdminPlaylists() {
  return readJson(KEYS.playlists, {})
}

export function getMergedPlaylists(basePlaylists = [], overrides = null) {
  const resolved = overrides ?? loadAdminPlaylists()
  const merged = basePlaylists.map((p) => (resolved[p.id] ? { ...p, ...resolved[p.id] } : p))
  const baseIds = new Set(basePlaylists.map((p) => p.id))
  for (const [id, over] of Object.entries(resolved)) {
    if (!baseIds.has(id)) merged.push(over)
  }
  return merged
}

// ---------------------------------------------------------------- synced lyrics
export function loadSyncedLyrics() {
  return readJson(KEYS.lyrics, {})
}

// ---------------------------------------------------------------- users
// No seeded users: the list starts empty and fills only with real
// accounts (26 Nov 2026 — dummy data removed per user instruction).
export function loadUsers() {
  const stored = readJson(KEYS.users, null)
  if (stored) return stored
  return []
}

export function saveUsers(users) {
  writeJson(KEYS.users, users)
  return users
}

// ---------------------------------------------------------------- activity log
// No seeded activity: the log starts empty and fills only with real
// admin actions (26 Nov 2026 — dummy data removed per user instruction).
export function getActivityLog() {
  const stored = readJson(KEYS.activity, null)
  if (stored) return stored
  return []
}

/** entry: { actor, action, detail } — at/id filled in automatically. */
export function logActivity(entry) {
  const log = getActivityLog()
  const full = { id: newId('act'), at: new Date().toISOString(), ...entry }
  const next = [full, ...log].slice(0, 100)
  writeJson(KEYS.activity, next)
  return full
}

// ---------------------------------------------------------------- site settings
// 10 Dec 2026 (migration 034): site settings and the Song of the Day
// override are GLOBAL — stored in public.site_settings (one row per
// key: 'site', 'song_of_day'), readable by every visitor, writable by
// admins only (RLS). Reads go to Supabase; localStorage is kept as a
// cache of the last server value and is the fallback ONLY when Supabase
// is unconfigured or the read fails (the result says which: `source`
// 'server' | 'local'). Every value is validated on read — only known
// fields with the right types survive, whatever the row holds.
export const SITE_SETTINGS_TABLE = 'site_settings'
export const SITE_SETTINGS_QUERY_KEY = ['site-settings', 'site']
export const SONG_OF_DAY_QUERY_KEY = ['site-settings', 'song_of_day']
const SITE_SETTINGS_STALE_MS = 5 * 60 * 1000

const DEFAULT_SITE_SETTINGS = {
  bioTa: '',
  bioEn: '',
  announcement: '',
  artistPickTrackId: '',
  pressPhotos: [],
  contactEmail: 'officialnandhamusic@gmail.com',
  // Link preview image (Admin → Site Settings): the image shown when the
  // site link is shared. Default is the brand OG card (1200x630).
  previewImage: '/assets/nandha-og.jpg',
  // Turnstile security check on auth forms (admin toggle, 17 Dec
  // 2026). Default ON — login must never break by default. OFF hides
  // the widget app-side; Supabase Attack Protection is separate.
  turnstileEnabled: 1,
}

// Field rules for sanitizeSiteSettings: max length per string field.
const SITE_TEXT_FIELDS = {
  bioTa: 5000,
  bioEn: 5000,
  announcement: 500,
  artistPickTrackId: 200,
  contactEmail: 254,
}
const MAX_PRESS_PHOTOS = 24
const MAX_URL_LENGTH = 2048
// Image references must be a site path ('/assets/...') or an http(s)
// URL — anything else (data:, blob:, other schemes) is dropped.
const SAFE_IMAGE_REF = /^(https?:\/\/[^\s]+|\/(?!\/)[^\s]*)$/i

function safeImageRef(value) {
  if (typeof value !== 'string') return null
  const v = value.trim()
  if (!v || v.length > MAX_URL_LENGTH || !SAFE_IMAGE_REF.test(v)) return null
  return v
}

/**
 * Validate a stored/fetched site-settings object. Returns a plain
 * object holding ONLY the known fields that have the right type (a
 * wrong-typed field is dropped, so the default shows instead), or null
 * when the input is not an object at all. Pure, exported for tests.
 */
export function sanitizeSiteSettings(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const clean = {}
  for (const [field, max] of Object.entries(SITE_TEXT_FIELDS)) {
    const v = raw[field]
    if (typeof v === 'string' && v.length <= max) clean[field] = v
  }
  if (Array.isArray(raw.pressPhotos)) {
    clean.pressPhotos = raw.pressPhotos.map(safeImageRef).filter(Boolean).slice(0, MAX_PRESS_PHOTOS)
  }
  if (raw.turnstileEnabled === 0 || raw.turnstileEnabled === 1) clean.turnstileEnabled = raw.turnstileEnabled
  else if (typeof raw.turnstileEnabled === 'boolean') clean.turnstileEnabled = raw.turnstileEnabled ? 1 : 0
  const preview = safeImageRef(raw.previewImage)
  if (preview) clean.previewImage = preview
  if (typeof raw.updatedAt === 'string' && raw.updatedAt.length <= 40) clean.updatedAt = raw.updatedAt
  return clean
}

/**
 * Validate a Song of the Day override: { date: Date.toDateString(),
 * trackId }. Returns the clean pair or null. Pure, exported for tests.
 */
export function sanitizeSongOfDay(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const { date, trackId } = raw
  if (typeof date !== 'string' || !date || date.length > 40) return null
  if (typeof trackId !== 'string' || !trackId || trackId.length > 200) return null
  return { date, trackId }
}

function withSiteDefaults(clean) {
  return { ...DEFAULT_SITE_SETTINGS, ...(clean || {}) }
}

// Last value read from / written to the server this session (null =
// none yet). loadSiteSettings / loadSongOfDay prefer it over the
// localStorage copy, so a synchronous read after a server read sees the
// global value.
let serverSiteSettings = null
let serverSongOfDay // undefined = never read; null = server has no override

/** The device copy (localStorage cache / pre-034 local value), validated. */
export function loadLocalSiteSettings() {
  return withSiteDefaults(sanitizeSiteSettings(readJson(KEYS.siteSettings, {})))
}

/** Synchronous best-known value: last server read, else the device copy. */
export function loadSiteSettings() {
  return serverSiteSettings ? { ...serverSiteSettings } : loadLocalSiteSettings()
}

function notifyPreviewImage(settings) {
  try {
    setSitePreviewImage(settings?.previewImage || null)
  } catch {
    // pageMeta is optional here — never break a settings read.
  }
}

async function readSettingsRow(key) {
  const { data, error } = await supabase
    .from('site_settings')
    .select('value, updated_at')
    .eq('key', key)
    .maybeSingle()
  if (error) throw error
  return data || null
}

async function upsertSettingsRow(key, value) {
  const { data, error } = await supabase
    .from('site_settings')
    .upsert({ key, value }, { onConflict: 'key' })
    .select('value, updated_at')
    .single()
  if (error) throw error
  return data || null
}

/**
 * Read the global site settings. Never throws.
 * -> { settings, source: 'server' | 'local', hasRow? }
 * 'local' only when Supabase is unconfigured or the read failed.
 * hasRow (server only): false = nothing saved globally yet.
 */
export async function fetchSiteSettings() {
  if (!supabase) return { settings: loadLocalSiteSettings(), source: 'local' }
  try {
    const row = await readSettingsRow('site')
    const settings = withSiteDefaults(sanitizeSiteSettings(row?.value))
    serverSiteSettings = settings
    // Cache only a real server row — with no row yet, the device copy
    // is left alone (it may hold the admin's pre-034 values).
    if (row) writeJson(KEYS.siteSettings, settings)
    notifyPreviewImage(settings)
    return { settings, source: 'server', hasRow: Boolean(row) }
  } catch (e) {
    reportError(e, { source: 'adminStore', table: SITE_SETTINGS_TABLE, op: 'read' })
    return { settings: loadLocalSiteSettings(), source: 'local' }
  }
}

/**
 * Save the site settings. Only known fields are stored.
 * -> { settings, source: 'server' | 'local' }
 * With Supabase configured the row is upserted and a failure THROWS
 * (the caller shows an honest error — nothing is "saved" locally to
 * pretend otherwise). With no Supabase it saves to this device only.
 */
export async function saveSiteSettings(settings) {
  const value = withSiteDefaults({
    ...sanitizeSiteSettings(loadSiteSettings()),
    ...sanitizeSiteSettings(settings),
    updatedAt: new Date().toISOString(),
  })
  if (!supabase) {
    writeJson(KEYS.siteSettings, value)
    return { settings: value, source: 'local' }
  }
  const row = await upsertSettingsRow('site', value)
  const saved = withSiteDefaults(sanitizeSiteSettings(row?.value) || sanitizeSiteSettings(value))
  serverSiteSettings = saved
  writeJson(KEYS.siteSettings, saved)
  notifyPreviewImage(saved)
  return { settings: saved, source: 'server' }
}

/** React Query hook for the global site settings ({ settings, source }). */
export function useSiteSettings() {
  return useQuery({
    queryKey: SITE_SETTINGS_QUERY_KEY,
    queryFn: fetchSiteSettings,
    staleTime: SITE_SETTINGS_STALE_MS,
    refetchOnWindowFocus: false,
    retry: 0,
  })
}

// ---------------------------------------------------------------- song of the day
// Shape matches catalog.js getSongOfTheDay: { date: today.toDateString(), trackId }.
// The override wins only when its date is today; with no override (or
// a stale one) the automatic pick (getSongOfTheDayFrom) applies.

/** The device copy of the override (localStorage cache), validated. */
export function loadLocalSongOfDay() {
  return sanitizeSongOfDay(readJson(KEYS.songOfDay, null))
}

/** Synchronous best-known override: last server read, else the device copy. */
export function loadSongOfDay() {
  if (serverSongOfDay !== undefined) return serverSongOfDay ? { ...serverSongOfDay } : null
  return loadLocalSongOfDay()
}

/**
 * Read the global Song of the Day override. Never throws.
 * -> { override: { date, trackId } | null, source: 'server' | 'local' }
 * override null = no override: callers use the automatic pick.
 */
export async function fetchSongOfDay() {
  if (!supabase) return { override: loadLocalSongOfDay(), source: 'local' }
  try {
    const row = await readSettingsRow('song_of_day')
    const override = sanitizeSongOfDay(row?.value)
    serverSongOfDay = override
    if (override) writeJson(KEYS.songOfDay, override)
    return { override, source: 'server' }
  } catch (e) {
    reportError(e, { source: 'adminStore', table: SITE_SETTINGS_TABLE, op: 'read' })
    return { override: loadLocalSongOfDay(), source: 'local' }
  }
}

/**
 * Set today's Song of the Day. -> { override, source }.
 * Throws on a server failure when Supabase is configured (see
 * saveSiteSettings); with no Supabase it saves to this device only.
 */
export async function saveSongOfDay(trackId, date = new Date()) {
  const value = sanitizeSongOfDay({ date: kolkataDateKey(date), trackId: String(trackId || '') })
  if (!value) throw new Error('Choose a song first.')
  if (!supabase) {
    writeJson(KEYS.songOfDay, value)
    return { override: value, source: 'local' }
  }
  const row = await upsertSettingsRow('song_of_day', value)
  const saved = sanitizeSongOfDay(row?.value) || value
  serverSongOfDay = saved
  writeJson(KEYS.songOfDay, saved)
  return { override: saved, source: 'server' }
}

/** React Query hook for the global override ({ override, source }). */
export function useSongOfDayOverride() {
  return useQuery({
    queryKey: SONG_OF_DAY_QUERY_KEY,
    queryFn: fetchSongOfDay,
    staleTime: SITE_SETTINGS_STALE_MS,
    refetchOnWindowFocus: false,
    retry: 0,
  })
}

/** Test hook: forget the in-memory server values. */
export function resetSiteSettingsMemory() {
  serverSiteSettings = null
  serverSongOfDay = undefined
}

// ---------------------------------------------------------------- no-result searches
export function getNoResultSearches() {
  return readJson(KEYS.noResultSearches, [])
}

// 10 Dec 2026: the local list only ever held THIS browser's misses, so
// the admin never saw what fans searched. Each miss is now ALSO sent to
// the server log (migration 031, record_search_miss RPC) — best-effort,
// fire-and-forget, never throws, never blocks the search page. The local
// list stays as the Analytics fallback when the server log is unreadable.
export function recordNoResultSearch(query) {
  const list = getNoResultSearches()
  const q = String(query || '').trim()
  if (!q) return list
  void recordSearchMissServer(q).catch(() => {})
  const existing = list.find((e) => e.query.toLowerCase() === q.toLowerCase())
  if (existing) {
    existing.count += 1
    existing.lastAt = new Date().toISOString()
  } else {
    list.push({ query: q, count: 1, lastAt: new Date().toISOString() })
  }
  writeJson(KEYS.noResultSearches, list)
  return list
}

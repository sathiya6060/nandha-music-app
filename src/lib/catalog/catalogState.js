// Catalog read state — row caches + source flag.
// Split from supabaseCatalog.js (item #11, 29 Nov 2026):
// verbatim move, behaviour identical. The row caches live here
// with the small reference-table fetchers that fill them, so the
// cache state never has to be exposed through accessors.
// (QUERY_DEFAULTS / STALE_TIME live in catalogHooks.js — their only
// consumer — so this module imports nothing from cache.js.)

import { supabase, isSupabaseConfigured } from '../supabase.js'
import { reportError } from '../monitoring.js'

// In-memory cache for the small artists/albums tables: every catalog
// fetch joins against them, and without this each hook (tracks,
// albums, playlists, track detail) re-fetched both tables. Only
// successful non-empty reads are cached; failures always re-try.
// Cleared on every admin write (supabaseAdmin.invalidateAfterWrite).
export const ROW_CACHE_TTL_MS = 5 * 60 * 1000
let artistsRowsCache = null // { at, rows }
let albumsRowsCache = null
// P-H1 (full audit, batch 2): the settled cache above only helps
// calls AFTER the first one settles. Home mounts fetchTracks +
// fetchAlbums + fetchArtists (+ the player's second useTracks) in the
// same tick, so every one of them fired its own artists/albums REST
// request before the first settled (11 REST calls per Home load).
// These in-flight promises dedupe the race: concurrent callers share
// the one request. The slot clears when the request settles (so a
// later call re-queries — no staleness beyond the tick), and a
// failure clears it too, so the next call retries instead of caching
// the rejection.
let artistsRowsPromise = null
let albumsRowsPromise = null
export function clearCatalogRowCache() {
  artistsRowsCache = null
  albumsRowsCache = null
  artistsRowsPromise = null
  albumsRowsPromise = null
}

// Last source that settled catalog data: 'unknown' until the first
// fetch settles, 'supabase' when the DB answered, 'error' when the DB
// could not be reached. There is no 'fallback' source any more
// (28 Nov 2026): the old boot value 'fallback' is what made the
// admin StatusStrip flash "Fallback demo data" on every cold load
// before the first fetch settled. Read-only diagnostic for smoke
// tests (window.nandhaCatalog, main.jsx).
let lastSource = 'unknown'
export function getCatalogSource() {
  return lastSource
}

// Whether any catalog fetch has settled yet. The admin StatusStrip
// uses this (not the source value) to tell "still loading" apart
// from "the DB answered".
export function isCatalogSourceSettled() {
  return catalogSourceSettled
}

// Admin shell subscription (admin redesign — shell): the env chip
// ("Live" / "Offline" / "Checking…") needs to re-render when a
// fetch settles. setCatalogSource() is the single place that assigns
// lastSource — every fetcher below goes through it — and it notifies
// listeners on the first settle and on every flip (a repeat of the
// same value is not an update). A listener added after a fetch has
// settled is called immediately with the current source, so a shell
// that mounts late still shows the right chip instead of
// "Checking…" forever; before any fetch settles, nobody is called.
let catalogSourceSettled = false
const catalogSourceListeners = new Set()
export function setCatalogSource(value) {
  const next = value === 'supabase' ? 'supabase' : value === 'error' ? 'error' : 'unknown'
  const changed = next !== lastSource
  const firstSettle = !catalogSourceSettled
  lastSource = next
  catalogSourceSettled = true
  if (changed || firstSettle) {
    for (const listener of [...catalogSourceListeners]) listener(next)
  }
}
export function onCatalogSourceChange(listener) {
  catalogSourceListeners.add(listener)
  if (catalogSourceSettled) listener(lastSource)
  return () => {
    catalogSourceListeners.delete(listener)
  }
}

export async function fetchArtistsRows() {
  if (artistsRowsCache && Date.now() - artistsRowsCache.at < ROW_CACHE_TTL_MS) {
    return { rows: artistsRowsCache.rows, source: 'supabase' }
  }
  if (!artistsRowsPromise) {
    artistsRowsPromise = loadArtistsRows().finally(() => {
      artistsRowsPromise = null
    })
  }
  return artistsRowsPromise
}

async function loadArtistsRows() {
  if (!isSupabaseConfigured || !supabase) {
    setCatalogSource('error')
    throw new Error('Supabase is not configured')
  }
  const { data, error } = await supabase
    .from('artists')
    .select('id, name, name_ta, bio_en, bio_ta, socials')
    .order('name', { ascending: true })
  if (error || !Array.isArray(data)) {
    if (error) {
      reportError(error, { source: 'supabaseCatalog', table: 'artists', op: 'read' })
    }
    setCatalogSource('error')
    throw error || new Error('artists read returned no data')
  }
  artistsRowsCache = { at: Date.now(), rows: data }
  return { rows: data, source: 'supabase' }
}

export async function fetchAlbumsRows() {
  if (albumsRowsCache && Date.now() - albumsRowsCache.at < ROW_CACHE_TTL_MS) {
    return { rows: albumsRowsCache.rows, source: 'supabase' }
  }
  if (!albumsRowsPromise) {
    albumsRowsPromise = loadAlbumsRows().finally(() => {
      albumsRowsPromise = null
    })
  }
  return albumsRowsPromise
}

async function loadAlbumsRows() {
  if (!isSupabaseConfigured || !supabase) {
    setCatalogSource('error')
    throw new Error('Supabase is not configured')
  }
  const { data, error } = await supabase
    .from('albums')
    .select('id, title_en, title_ta, artist_id, genre, cover_url, release_date, status')
    .order('release_date', { ascending: false, nullsFirst: false })
  if (error || !Array.isArray(data)) {
    if (error) {
      reportError(error, { source: 'supabaseCatalog', table: 'albums', op: 'read' })
    }
    setCatalogSource('error')
    throw error || new Error('albums read returned no data')
  }
  albumsRowsCache = { at: Date.now(), rows: data }
  return { rows: data, source: 'supabase' }
}

// Test/shuffle isolation: restore the initial unsettled source state.
export function resetCatalogSource() {
  catalogSource = 'unknown'
  catalogSourceSettled = false
}






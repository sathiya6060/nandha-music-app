// Nandha Music — Supabase catalog READ layer (Phase 1 / B1).
//
// Public pages and the player read through this module, NOT through
// src/data/catalog.js directly. There is NO static fallback any more
// (28 Nov 2026, user order: no demo data anywhere, only real data
// from the full database): when Supabase is unconfigured, unreachable
// or errors, the fetchers below THROW so React Query shows its error
// state — the pages show a neutral loading state while the DB
// answers, then an honest error / empty state, never the static
// catalog as if it were live data. An empty table is a legitimate
// empty catalog (rows [], source 'supabase').
//
// catalog.js still holds the real song story (mapTrack gap-fills the
// Vaazhvinil story from it until an admin fills the DB story column)
// and the REAL_TRACK_ID / getDaypart constants — it is no longer
// served as the catalog.
//
// Shape: DB rows are mapped to the UI shape catalog.js already uses
// (titleEn/titleTa, artist, album, audio128/audio320, cover, ...).
// One deliberate difference: the UI `id` of a track is its `slug`
// ('vaazhvinil-orumurayenum'), because routes (/track/:id), likes,
// the persisted player queue and the admin localStorage overrides all
// key tracks by slug. The DB uuid lives in `dbId` and is used for
// writes, lyrics and playlist membership (see supabaseAdmin.js and
// resolveTrackDbIds()).
//
// RLS reminder (supabase/migrations/001_schema.sql): anon reads
// PUBLISHED rows only; a signed-in admin (user_roles row) reads all.
// The anon role ALSO needs table GRANTs (GRANT SELECT ... TO anon) —
// without them PostgREST answers 42501 and this module falls back to
// the static catalog instead of crashing.
// Split into focused modules (item #11, 29 Nov 2026) —
// src/lib/catalog/*.js holds the code; this file re-exports the
// public API so existing imports keep working unchanged.
export { clearCatalogRowCache, getCatalogSource, isCatalogSourceSettled, setCatalogSource, onCatalogSourceChange } from './catalog/catalogState.js'
export { isUuid, slugify, findByIdOrSlug, resolveTrackDbIds } from './catalog/catalogIds.js'
export { mapTrack } from './catalog/catalogMappers.js'
export { fetchTrack, fetchSlugRedirect, shapeLyricsRows, fetchLyricsForTrack } from './catalog/catalogFetch.js'
export { useTracks, useTrack, useAlbums, useArtists, usePlaylists } from './catalog/catalogHooks.js'
export { searchTracksIn, getDaypartTracksFrom, getDailyMixFrom, getSongOfTheDayFrom } from './catalog/catalogDiscovery.js'

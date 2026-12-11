// Nandha Music — Supabase admin WRITES (Phase 1 / B1).
//
// Admin upserts/deletes go to the Supabase tables with the signed-in
// user's session. The client admin lock is the is_admin() RPC result
// (src/lib/auth.jsx calls supabase.rpc('is_admin') once per session;
// the email allowlist is only the fallback while that RPC is
// unavailable — see the contract in auth.jsx). RLS (user_roles) is
// still the real gate: every write below verifies rows were affected
// and throws 'No rows affected — check admin role/RLS' when a write
// silently affects 0 rows (e.g. the user_roles row is missing).
//
// Rules:
// - NEVER the service_role key: only the anon client (supabase.js).
// - Audio uploads go to the existing private bucket "audio"; the stored
//   audio_128_url/audio_320_url stay Storage object paths like
//   'audio/<file>.mp3', never public URLs (signed-URL playback stays).
// - Cover uploads go to bucket "covers" (exists; public). If the bucket
//   were missing, the caller gets a 'covers-bucket' error and the UI shows
//   "Covers bucket not set up yet — ask the admin to create it in
//   Supabase" instead of crashing.
// - The tracks/albums tables only accept status draft/scheduled/
//   published (DB check). UI-only 'unlisted' is stored as 'draft';
//   'deleted' is a hard delete (no deleted status in the DB).
// - The artists table has NO photo column; lyrics go to the `lyrics`
//   table; artist photos are returned so the caller can keep a local
//   override (see ArtistsAdmin). Tracks DO have hook/lyricist/
//   description/story/scheduled_at columns (002_gapfix_columns.sql);
//   featuredArtists deliberately has NO column — the editor shows a
//   "not stored yet" note instead of silently discarding it.
// - RLS: writes need a user_roles row with role 'admin' (set up in the
//   database). An RLS failure surfaces "Admin role not set up in the
//   database yet"; a missing table GRANT surfaces the permissions
//   message. Nothing fails silently, and a failed Supabase write NEVER
//   falls back to localStorage (that would fake a success).
// Split into focused modules (item #11, 29 Nov 2026) —
// src/lib/admin/*.js holds the code; this file re-exports the
// public API so existing imports keep working unchanged.
export { getAdminRoleWarning, onAdminRoleWarning, supabaseWritesEnabled, adminErrorMessage, adminDeleteErrorMessage, invalidateAfterWrite } from './admin/adminErrors.js'
export { UPLOAD_TIMEOUT_MS, SAVE_TIMEOUT_MS, withTimeout, NO_ROWS_ERROR } from './admin/adminDb.js'
export { validateAudioFile, validateCoverFile, uploadCover, uploadSubmissionAudio, uploadSubmissionCover, uploadPreviewClip } from './admin/adminUploads.js'
export { matchRowByFields } from './admin/adminResolve.js'
export { saveTrackToSupabase, deleteTrackFromSupabase, saveLyricsToSupabase, submitTrackForReview, reviewTrack } from './admin/adminTracks.js'
export { saveAlbumToSupabase, deleteAlbumFromSupabase } from './admin/adminAlbums.js'
export { saveArtistToSupabase, countArtistDependents, deleteArtistFromSupabase } from './admin/adminArtists.js'
export { savePlaylistToSupabase, deletePlaylistFromSupabase } from './admin/adminPlaylists.js'

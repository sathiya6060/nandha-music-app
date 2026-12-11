-- ============================================================================
-- 026_hide_internal_track_columns.sql (9 Dec 2026) — audit P1-17
--
-- Anonymous visitors could SELECT internal review columns on public
-- tracks (review_note, submitted_by, reviewed_by, reviewed_at). RLS is
-- row-level only, so the fix is COLUMN privileges: anon loses the
-- table-wide SELECT and gets an explicit list of public columns.
-- authenticated keeps table SELECT (RLS still limits rows; owner
-- artists need review_note on their own drafts — My submissions).
--
-- Client contract: src/lib/catalog/catalogFetch.js retries with
-- TRACK_COLUMNS_PUBLIC on 42501 (permission denied for column), so a
-- guest catalog read never breaks.
-- IDEMPOTENT. APPLY: Supabase dashboard -> SQL Editor -> Run.
-- ============================================================================

revoke select on table public.tracks from anon;

grant select (
  id, slug, title_en, title_ta, artist_id, album_id, composer, lyricist,
  genre, language, duration_sec, audio_128_url, audio_320_url, cover_url,
  status, plays, release_date, hook_start_sec, hook_duration_sec,
  description, story, scheduled_at, review_status, created_at, updated_at
) on table public.tracks to anon;

-- Verify (expect review_note / submitted_by / reviewed_by / reviewed_at
-- ABSENT for anon):
--   select column_name from information_schema.column_privileges
--   where table_schema = 'public' and table_name = 'tracks'
--     and grantee = 'anon' and privilege_type = 'SELECT' order by 1;

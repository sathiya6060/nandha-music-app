-- ============================================================================
-- 029_revoke_review_columns_authenticated.sql (10 Dec 2026) — code review #6
-- IDEMPOTENT. APPLY after 028: Supabase dashboard -> SQL Editor -> Run.
--
-- Follow-up to 028. Internal review columns (review_note, submitted_by,
-- reviewed_by, reviewed_at) were still readable by every signed-in
-- user. The client now reads them only through the SECURITY DEFINER
-- RPCs (track_review_info from 028, tracks_review_info below), which
-- return them to an admin or to the owning artist only, so
-- `authenticated` gets the same column-level SELECT as anon (026).
--
--   * Table SELECT on public.tracks is revoked from authenticated and
--     replaced by the 026 public column list (incl. created_at /
--     updated_at). RLS still limits rows.
--   * INSERT / UPDATE / DELETE grants are NOT touched (001): admins
--     and the artist submit path still write review columns.
--   * public.tracks_review_info(p_tracks uuid[]) is the batch form of
--     track_review_info(uuid) for list screens (admin review queue /
--     tracks list, artist My submissions). Same rules: signed-in,
--     not blocked, admin or owner artist; anything else gets no row.
--
-- Client contract: src/lib/catalog/catalogFetch.js selects only the
-- public columns and merges the review fields from
-- tracks_review_info() when a user is signed in; src/lib/admin/
-- adminTracks.js writes submitted_by only when the value is known.
-- ============================================================================

-- A. authenticated: public columns only (same list as 026 for anon).
--    REVOKE of the table privilege also drops column privileges, so
--    re-running this block is safe.
revoke select on table public.tracks from authenticated;

grant select (
  id, slug, title_en, title_ta, artist_id, album_id, composer, lyricist,
  genre, language, duration_sec, audio_128_url, audio_320_url, cover_url,
  status, plays, release_date, hook_start_sec, hook_duration_sec,
  description, story, scheduled_at, review_status, created_at, updated_at
) on table public.tracks to authenticated;

-- B. Batch review fields for admins and owner artists only.
create or replace function public.tracks_review_info(p_tracks uuid[])
returns table (
  id uuid,
  review_status text,
  review_note text,
  submitted_by uuid,
  reviewed_by uuid,
  reviewed_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.review_status, t.review_note, t.submitted_by, t.reviewed_by, t.reviewed_at
  from public.tracks t
  where t.id = any (p_tracks)
    and auth.uid() is not null
    and not public.is_blocked()
    and (
      public.is_admin()
      or (
        public.is_artist()
        and exists (
          select 1 from public.artists a
          where a.id = t.artist_id
            and a.owner_id = auth.uid()
        )
      )
    )
$$;
revoke execute on function public.tracks_review_info(uuid[]) from public;
revoke execute on function public.tracks_review_info(uuid[]) from anon;
grant execute on function public.tracks_review_info(uuid[]) to authenticated;

-- Verify:
--   select column_name from information_schema.column_privileges
--   where table_schema = 'public' and table_name = 'tracks'
--     and grantee = 'authenticated' and privilege_type = 'SELECT' order by 1;
--     -> no review_note / submitted_by / reviewed_by / reviewed_at
--   select has_table_privilege('authenticated', 'public.tracks', 'update');
--     -> true
--   select has_function_privilege('anon', 'public.tracks_review_info(uuid[])', 'execute');
--     -> false

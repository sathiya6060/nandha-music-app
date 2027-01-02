-- Hide playlists.owner_id from API readers.
-- Curated playlists are public by design, but the table-level SELECT
-- grant let anyone read owner_id on those rows through PostgREST.
-- Replace it with column-level SELECT grants that exclude owner_id.
-- Owners still insert/update owner_id (separate column privileges);
-- row access stays enforced by the existing RLS policies.

revoke select on table public.playlists from public, anon, authenticated;

grant select (id, title_en, title_ta, description_en, description_ta,
              cover_url, is_curated, created_at, updated_at)
  on table public.playlists to anon, authenticated;

-- ============================================================================
-- 040_hide_artist_owner_id.sql (2 Jan 2027) — ID vulnerability E2E, item 2.
-- IDEMPOTENT. APPLY after 039: Supabase dashboard -> SQL Editor -> Run.
--
-- Artists are public catalog rows, but the table-level SELECT grant
-- (001) let anyone read artists.owner_id through PostgREST, exposing
-- the auth user id behind every artist profile. Same fix shape as
-- 012 (playlists) and 026/029 (tracks):
--
--   * Table SELECT on public.artists is revoked from public, anon and
--     authenticated and replaced by column-level SELECT grants that
--     exclude owner_id. RLS still limits rows ("artists: public
--     read", 001).
--   * INSERT / UPDATE / DELETE grants are NOT touched (001): admins
--     still assign owner_id, and an owner artist still edits their
--     own row. The owner-update policy is re-asserted with its
--     WITH CHECK (first added in 018) so an owner can never reassign
--     the row to another user or clear owner_id.
--   * The one client read that filtered on owner_id (SubmitTrack:
--     "my artist profiles") moves to public.my_artist_profiles(), a
--     SECURITY DEFINER RPC that returns only the caller's own
--     id/name rows and never returns owner_id itself. Filtering on
--     owner_id from the client would need SELECT on that column,
--     which is exactly what this migration removes.
--
-- Client contract: catalog reads select explicit public columns
-- (src/lib/catalog/catalogState.js); SubmitTrack calls
-- my_artist_profiles() instead of filtering artists by owner_id.
-- ============================================================================

-- A. Public columns only, for anon and authenticated alike.
--    REVOKE of the table privilege also drops column privileges, so
--    re-running this block is safe.
revoke select on table public.artists from public, anon, authenticated;

grant select (id, name, name_ta, bio_en, bio_ta, socials,
              created_at, updated_at)
  on table public.artists to anon, authenticated;

-- B. Owner update: USING sees the old row, WITH CHECK constrains the
--    new row, so owner_id cannot be reassigned or cleared by the
--    owner. (Re-asserted from 018; drop/create keeps this idempotent
--    even if 018 was applied by hand with a different shape.)
drop policy if exists "artists: owner update" on public.artists;
create policy "artists: owner update"
  on public.artists for update
  using (owner_id = auth.uid() and public.is_artist() and not public.is_blocked())
  with check (owner_id = auth.uid() and public.is_artist() and not public.is_blocked());

-- C. The caller's own artist profiles, without exposing owner_id.
create or replace function public.my_artist_profiles()
returns table (
  id uuid,
  name text
)
language sql
stable
security definer
set search_path = public
as $$
  select a.id, a.name
  from public.artists a
  where a.owner_id = auth.uid()
    and auth.uid() is not null
    and not public.is_blocked()
  order by a.name asc
$$;
revoke execute on function public.my_artist_profiles() from public;
revoke execute on function public.my_artist_profiles() from anon;
grant execute on function public.my_artist_profiles() to authenticated;

-- Verify:
--   select column_name from information_schema.column_privileges
--   where table_schema = 'public' and table_name = 'artists'
--     and grantee in ('anon', 'authenticated')
--     and privilege_type = 'SELECT' order by 1, 2;
--     -> no owner_id row for either grantee
--   select has_table_privilege('authenticated', 'public.artists', 'update');
--     -> true
--   select has_function_privilege('anon', 'public.my_artist_profiles()', 'execute');
--     -> false
--   As anon via PostgREST: GET /rest/v1/artists?select=owner_id
--     -> 401/403 permission denied; select=id,name -> 200.

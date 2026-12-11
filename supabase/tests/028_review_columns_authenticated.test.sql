-- ============================================================================
-- Nandha Music — 028_review_columns_authenticated.test.sql
-- Run AFTER migrations 001-028. Read-only assertions (rolled back).
-- ============================================================================

begin;

do $$
begin
  -- #8: the rename trigger never overwrites an existing redirect.
  if pg_get_functiondef('public.tracks_slug_redirect()'::regprocedure)
       not ilike '%on conflict (old_slug) do nothing%' then
    raise exception 'ASSERTION FAILED: tracks_slug_redirect still overwrites redirects';
  end if;

  -- #6: review fields RPC is for signed-in callers only.
  if has_function_privilege('anon', 'public.track_review_info(uuid)', 'execute') then
    raise exception 'ASSERTION FAILED: anon can execute track_review_info';
  end if;
  if not has_function_privilege('authenticated', 'public.track_review_info(uuid)', 'execute') then
    raise exception 'ASSERTION FAILED: authenticated cannot execute track_review_info';
  end if;
  if not (select prosecdef from pg_proc
          where oid = 'public.track_review_info(uuid)'::regprocedure) then
    raise exception 'ASSERTION FAILED: track_review_info must be SECURITY DEFINER';
  end if;
  -- No JWT (auth.uid() is null) -> no rows, never the review fields.
  if exists (select 1 from public.tracks t, public.track_review_info(t.id) r) then
    raise exception 'ASSERTION FAILED: track_review_info returned rows without a caller';
  end if;

  -- #3: redis-cache verification reads.
  if not has_table_privilege('service_role', 'public.artists', 'select')
     or not has_table_privilege('service_role', 'public.albums', 'select')
     or not has_table_privilege('service_role', 'public.lyrics', 'select') then
    raise exception 'ASSERTION FAILED: service_role needs SELECT on artists/albums/lyrics';
  end if;
end $$;

rollback;

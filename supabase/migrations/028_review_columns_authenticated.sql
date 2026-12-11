-- ============================================================================
-- 028_review_columns_authenticated.sql (10 Dec 2026) — code review #6, #8, #3
-- IDEMPOTENT. APPLY after 027: Supabase dashboard -> SQL Editor -> Run.
--
-- A. Review #6 — internal review columns (review_note, submitted_by,
--    reviewed_by, reviewed_at) are still readable by every signed-in
--    user (026 hid them from anon only).
--
--    CHOICE: NO column-level revoke for `authenticated` in this
--    migration. Postgres column privileges are per ROLE, not per row,
--    and admins and owner artists use the same `authenticated` role.
--    A 026-style column grant would therefore also take the columns
--    away from them, and the current client would break:
--      * src/lib/catalog/catalogFetch.js selects review_note,
--        submitted_by first and falls back to TRACK_COLUMNS_PUBLIC on
--        42501, so admins and artists would silently get
--        reviewNote = '' and submittedBy = null;
--      * src/pages/SubmitTrack.jsx shows reviewNote on the artist's
--        own submissions, which would always be blank;
--      * src/lib/admin/adminTracks.js writes uiTrack.submittedBy back
--        on save, so every admin edit would set submitted_by to NULL
--        (data loss).
--    Instead this adds public.track_review_info(p_track), a SECURITY
--    DEFINER read that returns the review fields ONLY to an admin or
--    to the owning artist (same ownership rule as the
--    "tracks: owner artist select" policy, 022). Once the client reads
--    review fields through this RPC, a follow-up migration can revoke
--    table SELECT from authenticated and grant the 026 public column
--    list. Until then the exposure documented in review #6 REMAINS.
--
-- B. Review #8 — slug-redirect hijack: the rename trigger (013) did
--    `on conflict (old_slug) do update set track_id = ...`, so an
--    artist could re-point another track's old public link to their
--    own track. An existing redirect is now never overwritten.
--
-- C. Review #3 — the redis-cache Edge Function now verifies artist /
--    album names and lyrics in a non-admin Home cache write against
--    the DB with the service_role key. This project has no default
--    table grants (see 009/021/022), so service_role needs SELECT on
--    these three public catalog tables (anon can already read them).
-- ============================================================================

-- A. Review fields for admins and owner artists only.
create or replace function public.track_review_info(p_track uuid)
returns table (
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
  select t.review_status, t.review_note, t.submitted_by, t.reviewed_by, t.reviewed_at
  from public.tracks t
  where t.id = p_track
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
revoke execute on function public.track_review_info(uuid) from public;
revoke execute on function public.track_review_info(uuid) from anon;
grant execute on function public.track_review_info(uuid) to authenticated;

-- B. Never overwrite a redirect that already exists (it may belong to
--    another track). Same function name, so the 013 trigger keeps
--    calling it.
create or replace function public.tracks_slug_redirect()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.slug is distinct from new.slug then
    insert into public.slug_redirects (old_slug, track_id)
    values (old.slug, new.id)
    on conflict (old_slug) do nothing;
  end if;
  return new;
end;
$$;

-- C. redis-cache verification reads (service_role, read-only).
grant select on public.artists, public.albums, public.lyrics to service_role;

-- Verify:
--   select pg_get_functiondef('public.tracks_slug_redirect()'::regprocedure);
--     -> contains 'do nothing'
--   select has_function_privilege('anon', 'public.track_review_info(uuid)', 'execute');
--     -> false
--   select has_table_privilege('service_role', 'public.lyrics', 'select');
--     -> true

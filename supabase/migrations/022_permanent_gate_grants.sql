-- ============================================================================
-- Nandha Music — 022_permanent_gate_grants.sql (5 Dec 2026)
--
-- Permanent regression gate: codify the remaining Edge Function /
-- client table grants identified by the 5 Dec 2026 E2E audit.
--
-- RLS policies alone are not enough: PostgREST also requires table
-- privileges, and service_role bypassing RLS does not remove that
-- requirement. These are the least-privilege grants for accesses that
-- already exist in code:
--   redis-cache       service_role SELECT user_roles (admin DEL check)
--   publish-scheduled service_role UPDATE tracks + INSERT audit log
--   delete-account    service_role DELETE library rows + INSERT audit
--   catalog client    anon/authenticated SELECT slug_redirects
--   preview client    authenticated CRUD track_preview_tokens (RLS
--                     policies remain the row-level gate)
--
-- Playback-chain grants are migration 021; tracks SELECT for
-- service_role is migration 009; check_audio_mint_rate EXECUTE is
-- migration 017. The CI contract test
-- (src/lib/__tests__/grantPolicyContract.test.js) fails if any row of
-- the access matrix loses its grant, and
-- supabase/tests/022_permanent_gate_grants.test.sql asserts the same
-- privileges against a real database.
-- ============================================================================

grant select on public.user_roles to service_role;
grant update on public.tracks to service_role;
grant insert on public.admin_audit_log to service_role;
grant delete on public.liked_tracks, public.followed_artists,
  public.playlists to service_role;

grant select on public.slug_redirects to anon, authenticated;
grant select, insert, update, delete
  on public.track_preview_tokens to authenticated;

-- Owner-artist SELECT (audit P1-4): without these, an artist cannot
-- read back its own draft (INSERT ... RETURNING, My submissions),
-- and lyrics/preview-token policy EXISTS checks cannot see draft
-- tracks. Blocked artists are denied, matching migration 018 writes.
drop policy if exists "tracks: owner artist select" on public.tracks;
create policy "tracks: owner artist select"
  on public.tracks for select
  to authenticated
  using (
    public.is_artist()
    and exists (
      select 1 from public.artists a
      where a.id = tracks.artist_id
        and a.owner_id = auth.uid()
    )
    and not public.is_blocked()
  );

drop policy if exists "albums: owner artist select" on public.albums;
create policy "albums: owner artist select"
  on public.albums for select
  to authenticated
  using (
    public.is_artist()
    and exists (
      select 1 from public.artists a
      where a.id = albums.artist_id
        and a.owner_id = auth.uid()
    )
    and not public.is_blocked()
  );

drop policy if exists "lyrics: owner artist select" on public.lyrics;
create policy "lyrics: owner artist select"
  on public.lyrics for select
  to authenticated
  using (
    public.is_artist()
    and exists (
      select 1
      from public.tracks t
      join public.artists a on a.id = t.artist_id
      where t.id = lyrics.track_id
        and a.owner_id = auth.uid()
    )
    and not public.is_blocked()
  );

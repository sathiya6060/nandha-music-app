-- ============================================================================
-- Nandha Music — 018_audit_batch1_artist_surface.sql (full audit 30 Nov 2026,
-- batch 1: S1 + artist-submission surface C-H1, S2, S3, S4, S5, S6, C-M2, C-M3)
--
-- WHAT IT FIXES (verified in code on main c9e0051; see the audit report
-- ~/workspace/full-audit-2026-11-30.md for the evidence):
--   * S1 (High): profiles.blocked was enforced client-side only
--     (AuthProvider checkBlockedStatus). A blocked user could sign in
--     via the Auth API and keep writing through PostgREST + Edge
--     Functions until their JWT expired. This migration adds
--     `and not public.is_blocked()` to EVERY authenticated write
--     policy (public tables + storage) and rejects blocked callers
--     in the admin RPCs. Public READ policies are untouched —
--     published content is public by design; the threat is writes
--     and privileged access. Edge Function gates (get-audio-url,
--     redis-cache) are in the matching code change, not here.
--   * C-H1 (High) — FALSE POSITIVE on the mechanism, verified
--     against LIVE data 30 Nov 2026 (not the audit's claim): the
--     audit said 013's policies could never match because
--     storage.objects.name is bucket-relative
--     ('submissions/<uid>/...'). That is WRONG. supabase-js stores
--     the object under the EXACT path passed to upload(), and the
--     client passes `audio/submissions/<uid>/<slug>.mp3` /
--     `covers/submissions/<uid>/...` — so the object name DOES
--     carry the `audio/` / `covers/` prefix. Proof, live: every
--     published track's audio_320_url is `audio/<file>.mp3` (and
--     get-audio-url mints it — playback verified live), and every
--     cover_url is `.../public/covers/covers/<file>.webp` (double
--     covers/ — bucket + path — and the covers display live). The
--     013 prefixes were CORRECT. This migration keeps them verbatim
--     and only adds the S2/S3 restrictions below. No submission has
--     been attempted live yet — the parent's live check is a real
--     artist upload, which must SUCCEED on the prefix.
--   * S2 (Medium): submission policies had no per-user scoping — any
--     artist could overwrite another artist's pending audio (the
--     client uses upsert:true). The path is now scoped to the
--     caller's own uid, enforced server-side (the client-passed
--     userId is untrusted). An audio UPDATE policy is added because
--     upsert needs one.
--   * S3 (Medium): arbitrary file types could go into the public
--     covers bucket via submissions/ (all type checks were
--     client-side). The covers submission policy now allows raster
--     images only (jpg/png/webp/gif — the client allowlist), and
--     the audio submission policy allows .mp3 only.
--   * S4 (Medium): artists could edit/delete lyrics of a PUBLISHED
--     track (005 guarded tracks/albums only). The lyrics artist
--     policies now require the track to be draft/scheduled.
--   * S5 (Medium): artists could delete or demote their own
--     published tracks/albums (005's WITH CHECK only constrains the
--     NEW row). The artist update/delete USING clauses now require
--     the OLD row to be draft/scheduled too.
--   * S6 (Medium): the artists owner-update policy had no WITH
--     CHECK and no is_artist() requirement — ownership could be
--     transferred to any uuid. Now WITH CHECK (owner_id =
--     auth.uid()) + is_artist() on both sides.
--   * C-M2 (Medium): admin_set_user() deleted ALL user_roles then
--     inserted one, collapsing the multi-role model (001) — e.g.
--     re-saving an artist+admin user as 'admin' silently dropped
--     their artist role. The role write is now surgical, with role
--     hierarchy listener < artist < admin: setting 'admin' ADDS
--     admin and keeps lower roles; setting 'artist' removes admin
--     and keeps artist; setting 'listener' removes all elevated
--     roles. A no-op re-save changes nothing. The 016 self-checks
--     (cannot demote/block self) are preserved verbatim.
--   * C-M3 (Medium): the DB artist role was never read client-side
--     (005 granted is_admin() to authenticated, but is_artist()
--     had NO grant, so the client RPC would 42501). Grant added;
--     the client change reads it (auth.jsx / AuthProvider).
--
-- DELIBERATE DEVIATIONS (documented, not oversights):
--   * S3's second half ("exclude covers/submissions/% from public
--     read") is NOT applied: approved covers STAY at the
--     submissions/ path after approve (adminUploads.js), so
--     excluding them from public read would break every approved
--     track's cover. The raster-only insert restriction is the
--     fix that closes the arbitrary-type hole.
--   * validate_preview_token() is untouched: preview tokens are
--     bearer capabilities (random uuids); revoking them on block
--     is finding S13 (later batch).
--   * delete-account / publish-scheduled Edge Functions are
--     untouched: self-deletion is not a privilege abuse, and the
--     scheduler is service-role/cron only.
--
-- INTERACTIONS CHECKED:
--   * Play counting (004/015) is safe: increment_track_plays() is
--     SECURITY DEFINER, so its nested tracks UPDATE bypasses RLS —
--     the S5 USING change cannot break it.
--   * The 013 review guard still clamps non-admin status flips to
--     draft; the S5 USING change rejects updates to published rows
--     before the trigger runs. Consistent, not conflicting.
--   * is_blocked() is STABLE and references no row, so Postgres
--     evaluates it once per query, not per row.
--   * Recovery if the only admin is ever blocked: the admin cannot
--     self-block (016), so this state needs direct SQL — the
--     dashboard owner unblocks via the SQL Editor. Same as before.
--
-- IDEMPOTENT: every policy is dropped before it is created; the
-- functions are CREATE OR REPLACE; grants are safe to re-run.
-- APPLY: Supabase dashboard → SQL Editor → paste → Run (project
-- nandha-music). Then run supabase/tests/018_audit_batch1_artist_surface.test.sql
-- in the same editor — it must PASS. On a database with only
-- 001–017 it FAILS at assertion 0 — that IS the pre-fix behaviour.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- §1 — S1: blocked users may not WRITE via PostgREST (public tables).
-- Every authenticated write policy gets `and not public.is_blocked()`.
-- Public read policies are unchanged.
-- ---------------------------------------------------------------------------

-- -- profiles (005 owner update; 001 admin all)
drop policy if exists "profiles: owner update" on public.profiles;
create policy "profiles: owner update"
  on public.profiles for update
  using (auth.uid() = id and not public.is_blocked())
  with check (auth.uid() = id and not public.is_blocked());

drop policy if exists "profiles: admin all" on public.profiles;
create policy "profiles: admin all"
  on public.profiles for all
  using (public.is_admin() and not public.is_blocked());

-- -- user_roles (001 admin all): a blocked admin cannot read the role list.
drop policy if exists "user_roles: admin all" on public.user_roles;
create policy "user_roles: admin all"
  on public.user_roles for all
  using (public.is_admin() and not public.is_blocked());

-- -- artists (001 owner update reworked here for S6; admin all blocked)
drop policy if exists "artists: owner update" on public.artists;
create policy "artists: owner update"
  on public.artists for update
  using (owner_id = auth.uid() and public.is_artist() and not public.is_blocked())
  with check (owner_id = auth.uid() and public.is_artist() and not public.is_blocked());

drop policy if exists "artists: admin all" on public.artists;
create policy "artists: admin all"
  on public.artists for all
  using (public.is_admin() and not public.is_blocked());

-- -- tracks: owner artist policies (005) + S5 published-row guard.
-- USING sees the OLD row: an artist may only touch draft/scheduled
-- rows at all. WITH CHECK (unchanged in shape) constrains the NEW row.
drop policy if exists "tracks: owner artist insert" on public.tracks;
create policy "tracks: owner artist insert"
  on public.tracks for insert
  with check (
    public.is_artist() and exists (
      select 1 from public.artists a
      where a.id = tracks.artist_id and a.owner_id = auth.uid()
    )
    and status in ('draft', 'scheduled')
    and plays = 0
    and not public.is_blocked()
  );

drop policy if exists "tracks: owner artist update" on public.tracks;
create policy "tracks: owner artist update"
  on public.tracks for update
  using (
    public.is_artist() and exists (
      select 1 from public.artists a
      where a.id = tracks.artist_id and a.owner_id = auth.uid()
    )
    and status in ('draft', 'scheduled')
    and not public.is_blocked()
  )
  with check (
    public.is_artist() and exists (
      select 1 from public.artists a
      where a.id = tracks.artist_id and a.owner_id = auth.uid()
    )
    and status in ('draft', 'scheduled')
    and not public.is_blocked()
  );

drop policy if exists "tracks: owner artist delete" on public.tracks;
create policy "tracks: owner artist delete"
  on public.tracks for delete
  using (
    public.is_artist() and exists (
      select 1 from public.artists a
      where a.id = tracks.artist_id and a.owner_id = auth.uid()
    )
    and status in ('draft', 'scheduled')
    and not public.is_blocked()
  );

drop policy if exists "tracks: admin all" on public.tracks;
create policy "tracks: admin all"
  on public.tracks for all
  using (public.is_admin() and not public.is_blocked());

-- -- albums: same shape as tracks (no plays column).
drop policy if exists "albums: owner artist insert" on public.albums;
create policy "albums: owner artist insert"
  on public.albums for insert
  with check (
    public.is_artist() and exists (
      select 1 from public.artists a
      where a.id = albums.artist_id and a.owner_id = auth.uid()
    )
    and status in ('draft', 'scheduled')
    and not public.is_blocked()
  );

drop policy if exists "albums: owner artist update" on public.albums;
create policy "albums: owner artist update"
  on public.albums for update
  using (
    public.is_artist() and exists (
      select 1 from public.artists a
      where a.id = albums.artist_id and a.owner_id = auth.uid()
    )
    and status in ('draft', 'scheduled')
    and not public.is_blocked()
  )
  with check (
    public.is_artist() and exists (
      select 1 from public.artists a
      where a.id = albums.artist_id and a.owner_id = auth.uid()
    )
    and status in ('draft', 'scheduled')
    and not public.is_blocked()
  );

drop policy if exists "albums: owner artist delete" on public.albums;
create policy "albums: owner artist delete"
  on public.albums for delete
  using (
    public.is_artist() and exists (
      select 1 from public.artists a
      where a.id = albums.artist_id and a.owner_id = auth.uid()
    )
    and status in ('draft', 'scheduled')
    and not public.is_blocked()
  );

drop policy if exists "albums: admin all" on public.albums;
create policy "albums: admin all"
  on public.albums for all
  using (public.is_admin() and not public.is_blocked());

-- -- lyrics: owner artist policies (005) + S4 published-track guard.
-- The guard lives inside the ownership EXISTS: the track must be
-- draft/scheduled, so a published track's lyrics are admin-only.
drop policy if exists "lyrics: owner artist insert" on public.lyrics;
create policy "lyrics: owner artist insert"
  on public.lyrics for insert
  with check (
    public.is_artist() and exists (
      select 1 from public.tracks t
      join public.artists a on a.id = t.artist_id
      where t.id = lyrics.track_id and a.owner_id = auth.uid()
        and t.status in ('draft', 'scheduled')
    )
    and not public.is_blocked()
  );

drop policy if exists "lyrics: owner artist update" on public.lyrics;
create policy "lyrics: owner artist update"
  on public.lyrics for update
  using (
    public.is_artist() and exists (
      select 1 from public.tracks t
      join public.artists a on a.id = t.artist_id
      where t.id = lyrics.track_id and a.owner_id = auth.uid()
        and t.status in ('draft', 'scheduled')
    )
    and not public.is_blocked()
  )
  with check (
    public.is_artist() and exists (
      select 1 from public.tracks t
      join public.artists a on a.id = t.artist_id
      where t.id = lyrics.track_id and a.owner_id = auth.uid()
        and t.status in ('draft', 'scheduled')
    )
    and not public.is_blocked()
  );

drop policy if exists "lyrics: owner artist delete" on public.lyrics;
create policy "lyrics: owner artist delete"
  on public.lyrics for delete
  using (
    public.is_artist() and exists (
      select 1 from public.tracks t
      join public.artists a on a.id = t.artist_id
      where t.id = lyrics.track_id and a.owner_id = auth.uid()
        and t.status in ('draft', 'scheduled')
    )
    and not public.is_blocked()
  );

drop policy if exists "lyrics: admin all" on public.lyrics;
create policy "lyrics: admin all"
  on public.lyrics for all
  using (public.is_admin() and not public.is_blocked());

-- -- playlists (005 owner insert/update/delete; 001 admin all)
drop policy if exists "playlists: owner insert" on public.playlists;
create policy "playlists: owner insert"
  on public.playlists for insert
  with check (owner_id = auth.uid() and is_curated = false and not public.is_blocked());

drop policy if exists "playlists: owner update" on public.playlists;
create policy "playlists: owner update"
  on public.playlists for update
  using (owner_id = auth.uid() and not public.is_blocked())
  with check (owner_id = auth.uid() and is_curated = false and not public.is_blocked());

drop policy if exists "playlists: owner delete" on public.playlists;
create policy "playlists: owner delete"
  on public.playlists for delete
  using (owner_id = auth.uid() and not public.is_blocked());

drop policy if exists "playlists: admin all" on public.playlists;
create policy "playlists: admin all"
  on public.playlists for all
  using (public.is_admin() and not public.is_blocked());

-- -- playlist_tracks (001 owner all; admin all)
drop policy if exists "playlist_tracks: owner all" on public.playlist_tracks;
create policy "playlist_tracks: owner all"
  on public.playlist_tracks for all
  using (
    exists (
      select 1 from public.playlists p
      where p.id = playlist_tracks.playlist_id and p.owner_id = auth.uid()
    )
    and not public.is_blocked()
  );

drop policy if exists "playlist_tracks: admin all" on public.playlist_tracks;
create policy "playlist_tracks: admin all"
  on public.playlist_tracks for all
  using (public.is_admin() and not public.is_blocked());

-- -- liked_tracks (001 owner all)
drop policy if exists "liked_tracks: owner all" on public.liked_tracks;
create policy "liked_tracks: owner all"
  on public.liked_tracks for all
  using (auth.uid() = user_id and not public.is_blocked());

-- -- play_events (010 authenticated insert)
drop policy if exists "play_events: authenticated insert" on public.play_events;
create policy "play_events: authenticated insert"
  on public.play_events for insert
  with check (
    user_id = auth.uid()
    and count <= 1
    and not public.is_blocked()
  );

-- -- followed_artists (003 owner all; admin all)
drop policy if exists "followed_artists: owner all" on public.followed_artists;
create policy "followed_artists: owner all"
  on public.followed_artists for all
  using (auth.uid() = user_id and not public.is_blocked());

drop policy if exists "followed_artists: admin all" on public.followed_artists;
create policy "followed_artists: admin all"
  on public.followed_artists for all
  using (public.is_admin() and not public.is_blocked());

-- -- recent_searches (014 owner all; admin all)
drop policy if exists "recent_searches: owner all" on public.recent_searches;
create policy "recent_searches: owner all"
  on public.recent_searches for all
  using (auth.uid() = user_id and not public.is_blocked());

drop policy if exists "recent_searches: admin all" on public.recent_searches;
create policy "recent_searches: admin all"
  on public.recent_searches for all
  using (public.is_admin() and not public.is_blocked());

-- -- track_preview_tokens (013 admin all; artist insert)
drop policy if exists "track_preview_tokens: admin all" on public.track_preview_tokens;
create policy "track_preview_tokens: admin all"
  on public.track_preview_tokens for all
  using (public.is_admin() and not public.is_blocked());

drop policy if exists "track_preview_tokens: artist insert" on public.track_preview_tokens;
create policy "track_preview_tokens: artist insert"
  on public.track_preview_tokens for insert
  to authenticated
  with check (
    public.is_artist() and exists (
      select 1 from public.tracks t
      join public.artists a on a.id = t.artist_id
      where t.id = track_preview_tokens.track_id
        and a.owner_id = auth.uid()
    )
    and not public.is_blocked()
  );

-- ---------------------------------------------------------------------------
-- §2 — S1: blocked users may not write storage either (006/011 admin
-- policies). Public reads are unchanged.
-- ---------------------------------------------------------------------------

-- -- audio bucket (006): admin select/insert/update/delete
drop policy if exists "audio: admin select" on storage.objects;
create policy "audio: admin select"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'audio' and public.is_admin() and not public.is_blocked());

drop policy if exists "audio: admin insert" on storage.objects;
create policy "audio: admin insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'audio' and public.is_admin() and not public.is_blocked());

drop policy if exists "audio: admin update" on storage.objects;
create policy "audio: admin update"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'audio' and public.is_admin() and not public.is_blocked())
  with check (bucket_id = 'audio' and public.is_admin() and not public.is_blocked());

drop policy if exists "audio: admin delete" on storage.objects;
create policy "audio: admin delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'audio' and public.is_admin() and not public.is_blocked());

-- -- covers bucket (006): admin insert/update/delete
drop policy if exists "covers: admin insert" on storage.objects;
create policy "covers: admin insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'covers' and public.is_admin() and not public.is_blocked());

drop policy if exists "covers: admin update" on storage.objects;
create policy "covers: admin update"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'covers' and public.is_admin() and not public.is_blocked())
  with check (bucket_id = 'covers' and public.is_admin() and not public.is_blocked());

drop policy if exists "covers: admin delete" on storage.objects;
create policy "covers: admin delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'covers' and public.is_admin() and not public.is_blocked());

-- -- previews bucket (011): admin insert/update/delete
drop policy if exists "previews: admin insert" on storage.objects;
create policy "previews: admin insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'previews' and public.is_admin() and not public.is_blocked());

drop policy if exists "previews: admin update" on storage.objects;
create policy "previews: admin update"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'previews' and public.is_admin() and not public.is_blocked())
  with check (bucket_id = 'previews' and public.is_admin() and not public.is_blocked());

drop policy if exists "previews: admin delete" on storage.objects;
create policy "previews: admin delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'previews' and public.is_admin() and not public.is_blocked());

-- ---------------------------------------------------------------------------
-- §3 — S2 + S3: artist submission uploads (replaces 013 §5).
--   * C-H1 is a FALSE POSITIVE (see the header): the 013 prefixes
--     'audio/submissions/%' / 'covers/submissions/%' DO match the
--     object names the client creates — supabase-js stores the exact
--     path passed to upload(), and the client passes the bucket
--     prefix in the path (proven live: audio_320_url is
--     `audio/<file>.mp3`; cover_url is `.../public/covers/covers/
--     <file>.webp`). The prefixes below are kept VERBATIM from 013;
--     only the S2/S3 restrictions are added. Changing the prefix to
--     'submissions/...' would BREAK every submission upload.
--   * S2: the path is scoped to the caller's own uid, enforced
--     server-side — the client-passed userId (SubmitTrack passes
--     the session uid, but it is untrusted input) can no longer
--     address another artist's pending audio.
--   * S3: type restriction at the DB level — audio submissions must
--     end .mp3 (the client always uploads <slug>.mp3); cover
--     submissions must be a raster image (jpg/png/webp/gif — the
--     client validateCoverFile allowlist). SVG/HTML can no longer
--     enter the public covers bucket through this path.
--   * The audio UPDATE policy is required because
--     uploadSubmissionAudio uses upsert:true (Supabase storage
--     upserts check the UPDATE policy on conflict). Covers use
--     upsert:false, so no covers UPDATE policy is needed.
-- ---------------------------------------------------------------------------
drop policy if exists "audio: artist submission insert" on storage.objects;
create policy "audio: artist submission insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'audio'
    and public.is_artist()
    and name like 'audio/submissions/' || auth.uid()::text || '/%'
    and name like '%.mp3'
    and not public.is_blocked()
  );

drop policy if exists "audio: artist submission update" on storage.objects;
create policy "audio: artist submission update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'audio'
    and public.is_artist()
    and name like 'audio/submissions/' || auth.uid()::text || '/%'
    and name like '%.mp3'
    and not public.is_blocked()
  )
  with check (
    bucket_id = 'audio'
    and public.is_artist()
    and name like 'audio/submissions/' || auth.uid()::text || '/%'
    and name like '%.mp3'
    and not public.is_blocked()
  );

drop policy if exists "covers: artist submission insert" on storage.objects;
create policy "covers: artist submission insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'covers'
    and public.is_artist()
    and name like 'covers/submissions/' || auth.uid()::text || '/%'
    and name ~* '\.(jpe?g|png|webp|gif)$'
    and not public.is_blocked()
  );

-- ---------------------------------------------------------------------------
-- §4 — S1: a blocked caller may not use the admin RPCs. Both functions
-- keep their 016 behaviour (self-demote/self-block checks, #variable_conflict
-- use_column for the 42702 ambiguity in the profiles upsert); the only
-- additions are the blocked-caller rejection after the is_admin check
-- and the C-M2 surgical role write in admin_set_user (below).
-- ---------------------------------------------------------------------------
create or replace function public.admin_list_users()
returns table (
  id uuid,
  email text,
  created_at timestamptz,
  role text,
  blocked boolean,
  display_name text
)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  -- 018 (S1): a blocked admin's JWT is dead for privileged reads too.
  if public.is_blocked() then
    raise exception 'blocked' using errcode = '42501';
  end if;
  return query
    select
      u.id::uuid,
      u.email::text,
      u.created_at::timestamptz,
      coalesce(
        (select 'admin' from public.user_roles r
          where r.user_id = u.id and r.role = 'admin' limit 1),
        (select 'artist' from public.user_roles r
          where r.user_id = u.id and r.role = 'artist' limit 1),
        p.role,
        'listener'
      )::text as role,
      coalesce(p.blocked, false)::boolean as blocked,
      p.display_name::text
    from auth.users u
    left join public.profiles p on p.id = u.id
    order by u.created_at desc;
end;
$$;

-- ---------------------------------------------------------------------------
-- §5 — C-M2: admin_set_user() role write is surgical (role hierarchy
-- listener < artist < admin), plus the S1 blocked-caller check.
--
-- Old code (007): `delete from user_roles where user_id = p_user_id`
-- then insert the one named role — the multi-role model (001) became
-- a singleton. Re-saving an artist+admin user as 'admin' silently
-- dropped their artist role (and a no-op re-save did the same).
--
-- New semantics — the named role becomes the user's HIGHEST role:
--   * 'admin'    → ADD admin; keep every lower role (an artist stays
--                   an artist). A no-op re-save changes nothing.
--   * 'artist'   → REMOVE admin if held; ADD artist. Demotion works.
--   * 'listener' → REMOVE all elevated roles.
-- The Users admin page's single-role dropdown keeps working: the
-- dropdown sets the user's effective (highest) role, and
-- admin_list_users() still reports admin > artist > profiles.role.
-- profiles.role stays in sync as the display role (unchanged).
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_user(
  p_user_id uuid,
  p_role text default null,
  p_blocked boolean default null
)
returns table (
  id uuid,
  email text,
  created_at timestamptz,
  role text,
  blocked boolean,
  display_name text
)
language plpgsql
security definer
set search_path = public
as $$
-- 016 FIX (30 Nov 02:20 IST, found by the live C3 test): the RETURNS TABLE
-- output column "id" collides with profiles.id in ON CONFLICT (id) —
-- PL/pgSQL raises 42702 ambiguous column. use_column resolves every
-- ambiguous reference to the table column (the OUT variables are never
-- read by name in this body). Kept verbatim in 018.
#variable_conflict use_column
declare
  _email text;
  _created_at timestamptz;
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  -- 018 (S1): a blocked caller may not use the admin RPCs at all —
  -- not even to unblock someone else (recovery is the SQL Editor).
  if public.is_blocked() then
    raise exception 'blocked' using errcode = '42501';
  end if;
  -- 016: an admin must not be able to demote or block themselves —
  -- there would be nobody left to undo it. Checked here, before
  -- any write, so a rejected call changes nothing.
  if p_user_id = auth.uid() then
    if p_role is not null and p_role <> 'admin' then
      raise exception 'cannot_change_own_role: an admin cannot demote their own account';
    end if;
    if p_blocked is true then
      raise exception 'cannot_block_self: an admin cannot block their own account';
    end if;
  end if;
  if p_role is not null and p_role not in ('listener', 'artist', 'admin') then
    raise exception 'invalid_role: %', p_role;
  end if;

  select u.email, u.created_at into _email, _created_at
    from auth.users u where u.id = p_user_id;
  if not found then
    raise exception 'user_not_found: %', p_user_id;
  end if;

  -- 018 (C-M2): surgical role write — add/remove ONLY what the named
  -- role implies, never a delete-all. user_roles is the authority RLS
  -- checks; profiles.role is kept in sync as the display role.
  if p_role is not null then
    if p_role = 'listener' then
      delete from public.user_roles where user_id = p_user_id;
    elsif p_role = 'artist' then
      -- Demote from admin if held; keep artist (and anything lower).
      delete from public.user_roles
        where user_id = p_user_id and role = 'admin';
      insert into public.user_roles (user_id, role)
        values (p_user_id, 'artist')
        on conflict (user_id, role) do nothing;
    else -- p_role = 'admin'
      -- Grant admin; keep every lower role (an artist stays an artist).
      insert into public.user_roles (user_id, role)
        values (p_user_id, 'admin')
        on conflict (user_id, role) do nothing;
    end if;
  end if;

  insert into public.profiles (id, email, role, blocked)
  values (p_user_id, _email, coalesce(p_role, 'listener'), coalesce(p_blocked, false))
  on conflict (id) do update set
    email = excluded.email,
    role = coalesce(p_role, public.profiles.role),
    blocked = coalesce(p_blocked, public.profiles.blocked),
    updated_at = now();

  return query
    select
      u.id::uuid,
      u.email::text,
      u.created_at::timestamptz,
      coalesce(
        (select 'admin' from public.user_roles r
          where r.user_id = u.id and r.role = 'admin' limit 1),
        (select 'artist' from public.user_roles r
          where r.user_id = u.id and r.role = 'artist' limit 1),
        p.role,
        'listener'
      )::text as role,
      coalesce(p.blocked, false)::boolean as blocked,
      p.display_name::text
    from auth.users u
    left join public.profiles p on p.id = u.id
    where u.id = p_user_id;
end;
$$;

-- Grants unchanged from 007/016 (re-issued so the file is self-contained):
-- authenticated only — never anon, never public.
revoke execute on function public.admin_list_users() from public;
revoke execute on function public.admin_set_user(uuid, text, boolean) from public;
grant execute on function public.admin_list_users() to authenticated;
grant execute on function public.admin_set_user(uuid, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- §6 — C-M3: the client reads the DB artist role via is_artist(), but
-- 005 granted execute on is_admin() only — without this grant the
-- client RPC fails with 42501 and artists keep resolving to listener.
-- ---------------------------------------------------------------------------
grant execute on function public.is_artist() to authenticated;

-- Verify (expect: every write policy below lists is_blocked() in its
-- qual/with_check; the submission policies use the bucket-prefixed
-- 'audio/submissions/' / 'covers/submissions/' prefix scoped to
-- auth.uid(); admin_set_user keeps the 016 self-checks and gains the
-- hierarchy write):
--   select schemaname, tablename, policyname, cmd,
--          coalesce(qual, '') || ' // ' || coalesce(with_check, '') as def
--   from pg_policies
--   where (schemaname = 'public' and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL'))
--      or (schemaname = 'storage' and tablename = 'objects' and cmd <> 'SELECT')
--   order by schemaname, tablename, policyname;
--   select pg_get_functiondef(oid) from pg_proc where proname = 'admin_set_user';
--   select has_function_privilege('authenticated', 'public.is_artist()', 'execute');

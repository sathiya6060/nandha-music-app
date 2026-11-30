-- ============================================================================
-- Nandha Music — 018_audit_batch1_artist_surface.test.sql
-- Run AFTER 018_audit_batch1_artist_surface.sql in the Supabase SQL Editor.
-- Conventions (015/016/017 tests): one transaction, JWT simulation via
-- set_config('request.jwt.claims', ...) as postgres, real users, real
-- admin. On ANY failure the transaction rolls back (nothing changes).
-- On success the test restores every row it touched, then COMMITs.
--
-- Sections:
--   0 — 018 is applied (fails on a database with only 001–017 — that IS
--       the pre-fix behaviour: is_artist() ungranted, admin_set_user
--       still deletes all roles, no is_blocked() in any write policy).
--   D — C-M2: admin_set_user() role hierarchy (admin keeps artist).
--   E — S1: a blocked admin is rejected by the admin RPCs.
--   F — Policy definitions: every write policy carries is_blocked(),
--       submission policies use the bucket-prefixed scoped paths
--       ('audio/submissions/<uid>/...', 'covers/submissions/<uid>/...'
--       — the C-H1 correction: the audit's 'submissions/'-only prefix
--       would break uploads; live cover_url/audio_320_url values
--       prove the object names carry the bucket prefix),
--       lyrics/tracks/albums carry the draft/scheduled guard,
--       artists owner update carries the WITH CHECK ownership guard.
--
-- What this CANNOT test (RLS is bypassed as postgres): the live
-- behaviour of the policies themselves — a real artist uploading to
-- submissions/ must succeed, a cross-artist overwrite / SVG cover /
-- published-track lyric edit / published-track demote / owner
-- transfer must 403, a blocked user's PostgREST write must fail.
-- Those are the parent's live checks (see the migration header).
-- ============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 0 — assert 018 is applied. On a database with only 001–017 these raise.
-- ---------------------------------------------------------------------------
do $$
begin
  if not has_function_privilege('authenticated', 'public.is_artist()', 'execute') then
    raise exception 'ASSERTION 0 FAILED: is_artist() is not granted to authenticated — run 018 first';
  end if;
  -- C-M2: the hierarchy write must be in the function body (old code
  -- deleted all roles before inserting one).
  if (select pg_get_functiondef('public.admin_set_user(uuid, text, boolean)'::regprocedure))
     not like '%delete from public.user_roles%where user_id = p_user_id and role = ''admin''%' then
    raise exception 'ASSERTION 0 FAILED: admin_set_user() does not contain the 018 hierarchy write — run 018 first';
  end if;
  if (select pg_get_functiondef('public.admin_set_user(uuid, text, boolean)'::regprocedure))
     not like '%is_blocked()%' then
    raise exception 'ASSERTION 0 FAILED: admin_set_user() has no blocked-caller check — run 018 first';
  end if;
  if (select pg_get_functiondef('public.admin_list_users()'::regprocedure))
     not like '%is_blocked()%' then
    raise exception 'ASSERTION 0 FAILED: admin_list_users() has no blocked-caller check — run 018 first';
  end if;
  -- S2: the audio submission insert policy must use the
  -- bucket-prefixed path the client uploads to, scoped to the
  -- caller's own uid (018 keeps 013's correct prefix and adds
  -- the uid scoping — the audit's 'submissions/'-only prefix
  -- would break every upload; see the migration header).
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'audio: artist submission insert'
      and with_check like '%audio/submissions/%'
      and with_check like '%auth.uid()%'
  ) then
    raise exception 'ASSERTION 0 FAILED: audio submission insert policy is not the 018 version — run 018 first';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Setup — resolve the real admin (auth.users + user_roles) and a real
-- non-admin user who HAS a profiles row (admin_set_user upserts profiles).
-- ---------------------------------------------------------------------------
do $$
declare
  _admin uuid;
  _target uuid;
  _target_roles text[];
  _target_profile_role text;
  _target_profile_blocked boolean;
  _admin_blocked boolean;
  _roles text[];
  _jwt jsonb;
  _has_admin boolean;
begin
  select u.id into _admin
  from auth.users u
  join public.user_roles r on r.user_id = u.id and r.role = 'admin'
  limit 1;
  if _admin is null then
    raise exception 'SETUP FAILED: no admin user found in user_roles';
  end if;
  select u.id into _target
  from auth.users u
  join public.profiles p on p.id = u.id
  where u.id <> _admin
    and not exists (select 1 from public.user_roles r where r.user_id = u.id and r.role = 'admin')
  limit 1;
  if _target is null then
    raise exception 'SETUP FAILED: no non-admin user with a profiles row found';
  end if;

  select array_agg(role order by role) into _target_roles
  from public.user_roles where user_id = _target;
  select role, blocked into _target_profile_role, _target_profile_blocked
  from public.profiles where id = _target;
  -- Section E blocks the admin via their profiles row; make sure the
  -- row exists (Task 2 seeded the listener's row, the admin's may
  -- still be missing — an UPDATE that touches 0 rows would make E
  -- a setup failure instead of a real failure). Leaving the row is
  -- correct state: admin_list_users() left-joins profiles.
  insert into public.profiles (id, email, role, blocked)
  select _admin, u.email, 'admin', false from auth.users u where u.id = _admin
  on conflict (id) do nothing;
  select blocked into _admin_blocked from public.profiles where id = _admin;

  -- D — C-M2 hierarchy: setting 'admin' on an artist must KEEP artist.
  -- (On 001–017 the second step deletes the artist role.)
  _jwt := jsonb_build_object('sub', _admin::text, 'role', 'authenticated');
  perform set_config('request.jwt.claims', _jwt::text, true);

  perform public.admin_set_user(_target, 'artist', null);
  select array_agg(role order by role) into _roles
  from public.user_roles where user_id = _target;
  if not ('artist' = any (_roles)) then
    raise exception 'ASSERTION D1 FAILED: after admin_set_user(target, ''artist''), user_roles = % (expected artist)', coalesce(_roles::text, 'NULL');
  end if;

  perform public.admin_set_user(_target, 'admin', null);
  select array_agg(role order by role) into _roles
  from public.user_roles where user_id = _target;
  if not ('artist' = any (_roles) and 'admin' = any (_roles)) then
    raise exception 'ASSERTION D2 FAILED: after admin_set_user(target, ''admin''), user_roles = % (expected artist AND admin — old code dropped artist)', coalesce(_roles::text, 'NULL');
  end if;

  -- Demotion still works: 'artist' removes admin, keeps artist.
  perform public.admin_set_user(_target, 'artist', null);
  select array_agg(role order by role) into _roles
  from public.user_roles where user_id = _target;
  if _roles <> array['artist'] then
    raise exception 'ASSERTION D3 FAILED: after demoting to ''artist'', user_roles = % (expected {artist})', coalesce(_roles::text, 'NULL');
  end if;

  -- 'listener' removes every elevated role.
  perform public.admin_set_user(_target, 'listener', null);
  if exists (select 1 from public.user_roles where user_id = _target) then
    raise exception 'ASSERTION D4 FAILED: after admin_set_user(target, ''listener''), user_roles is not empty';
  end if;

  -- Restore the target exactly (roles + profiles row).
  delete from public.user_roles where user_id = _target;
  if _target_roles is not null then
    insert into public.user_roles (user_id, role)
    select _target, unnest(_target_roles);
  end if;
  update public.profiles
  set role = _target_profile_role, blocked = _target_profile_blocked, updated_at = now()
  where id = _target;

  -- E — S1: a blocked admin is rejected by the admin RPCs.
  -- (On 001–017 the list call SUCCEEDS — blocked was never checked.)
  update public.profiles set blocked = true, updated_at = now() where id = _admin;
  begin
    perform public.admin_list_users();
    raise exception 'ASSERTION E1 FAILED: blocked admin could still call admin_list_users()';
  exception when sqlstate '42501' then
    if sqlerrm <> 'blocked' then
      raise exception 'ASSERTION E1 FAILED: admin_list_users() raised % instead of ''blocked''', sqlerrm;
    end if;
  end;
  begin
    perform public.admin_set_user(_admin, null, null);
    raise exception 'ASSERTION E2 FAILED: blocked admin could still call admin_set_user()';
  exception when sqlstate '42501' then
    if sqlerrm <> 'blocked' then
      raise exception 'ASSERTION E2 FAILED: admin_set_user() raised % instead of ''blocked''', sqlerrm;
    end if;
  end;
  update public.profiles set blocked = coalesce(_admin_blocked, false), updated_at = now() where id = _admin;

  -- E3: with the admin unblocked again, the RPC works (sanity).
  perform public.admin_list_users();
  select exists (select 1 from public.user_roles where user_id = _admin and role = 'admin') into _has_admin;
  if not _has_admin then
    raise exception 'ASSERTION E3 FAILED: admin lost their admin role during the test';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- F — Policy definitions. RLS is bypassed as postgres, so assert the
-- policy TEXT: every authenticated write policy must carry
-- is_blocked(), the submission policies the scoped bucket-relative
-- prefix, the lyrics/tracks/albums policies the draft/scheduled
-- guard, and artists owner update the ownership WITH CHECK.
-- ---------------------------------------------------------------------------
do $$
declare
  _missing text[];
  _r record;
begin
  -- F1: every write policy in the batch must reference is_blocked().
  select array_agg(schemaname || '.' || tablename || ' :: ' || policyname order by schemaname, tablename, policyname)
  into _missing
  from pg_policies
  where (
    (schemaname = 'public' and policyname in (
      'profiles: owner update', 'profiles: admin all',
      'user_roles: admin all',
      'artists: owner update', 'artists: admin all',
      'tracks: owner artist insert', 'tracks: owner artist update', 'tracks: owner artist delete', 'tracks: admin all',
      'albums: owner artist insert', 'albums: owner artist update', 'albums: owner artist delete', 'albums: admin all',
      'lyrics: owner artist insert', 'lyrics: owner artist update', 'lyrics: owner artist delete', 'lyrics: admin all',
      'playlists: owner insert', 'playlists: owner update', 'playlists: owner delete', 'playlists: admin all',
      'playlist_tracks: owner all', 'playlist_tracks: admin all',
      'liked_tracks: owner all',
      'play_events: authenticated insert',
      'followed_artists: owner all', 'followed_artists: admin all',
      'recent_searches: owner all', 'recent_searches: admin all',
      'track_preview_tokens: admin all', 'track_preview_tokens: artist insert'
    ))
    or (schemaname = 'storage' and tablename = 'objects' and policyname in (
      'audio: admin select', 'audio: admin insert', 'audio: admin update', 'audio: admin delete',
      'covers: admin insert', 'covers: admin update', 'covers: admin delete',
      'previews: admin insert', 'previews: admin update', 'previews: admin delete',
      'audio: artist submission insert', 'audio: artist submission update',
      'covers: artist submission insert'
    ))
  )
  and coalesce(qual, '') || ' // ' || coalesce(with_check, '') not like '%is_blocked()%';
  if _missing is not null then
    raise exception 'ASSERTION F1 FAILED: % write policy/policies have no is_blocked() check: %', array_length(_missing, 1), _missing;
  end if;

  -- F2: C-H1 correction — the submission policies use the
  -- bucket-prefixed paths the client actually uploads to
  -- ('audio/submissions/...', 'covers/submissions/...'); a
  -- 'submissions/'-only prefix would break every upload.
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'audio: artist submission insert'
      and with_check like '%audio/submissions/%'
  ) or not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'covers: artist submission insert'
      and with_check like '%covers/submissions/%'
  ) then
    raise exception 'ASSERTION F2 FAILED: a submission policy does not use the bucket-prefixed path the client uploads to (C-H1)';
  end if;

  -- F3: S3 — covers submissions allow raster images only; audio .mp3 only.
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'covers: artist submission insert'
      and with_check like '%jpe?g%'
  ) then
    raise exception 'ASSERTION F3 FAILED: covers submission policy has no raster-only restriction (S3)';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'audio: artist submission insert'
      and with_check like '%.mp3%'
  ) then
    raise exception 'ASSERTION F3 FAILED: audio submission policy has no .mp3 restriction (S3)';
  end if;

  -- F4: S4/S5 — the draft/scheduled guard on lyrics + tracks + albums.
  for _r in
    select policyname from pg_policies
    where schemaname = 'public'
      and policyname in (
        'lyrics: owner artist insert', 'lyrics: owner artist update', 'lyrics: owner artist delete',
        'tracks: owner artist update', 'tracks: owner artist delete',
        'albums: owner artist update', 'albums: owner artist delete'
      )
      and coalesce(qual, '') || ' // ' || coalesce(with_check, '') not like '%draft%'
  loop
    raise exception 'ASSERTION F4 FAILED: % has no draft/scheduled guard (S4/S5)', _r.policyname;
  end loop;

  -- F5: S6 — artists owner update must carry the ownership WITH CHECK.
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'artists'
      and policyname = 'artists: owner update'
      and coalesce(with_check, '') like '%owner_id = auth.uid()%'
      and coalesce(with_check, '') like '%is_artist()%'
  ) then
    raise exception 'ASSERTION F5 FAILED: artists owner update has no ownership WITH CHECK (S6)';
  end if;

  -- F6: S2 — the submission policies scope to the caller's own uid.
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname in ('audio: artist submission insert', 'audio: artist submission update', 'covers: artist submission insert')
      and coalesce(with_check, '') not like '%auth.uid()%'
  ) then
    raise exception 'ASSERTION F6 FAILED: a submission policy is not scoped to auth.uid() (S2)';
  end if;
end $$;

-- If we reach here, the test passed. Verify nothing was left changed:
--   select * from pg_policies where policyname like '%submission%';
--   select user_id, role from public.user_roles order by user_id, role;
commit;

-- ============================================================================
-- EXPECTED RESULT: "Success. No rows returned" (or the COMMIT notice).
-- Any exception above = FAIL — the transaction rolled back, nothing changed.
-- ============================================================================

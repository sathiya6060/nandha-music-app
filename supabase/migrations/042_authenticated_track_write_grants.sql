-- 042: restore authenticated artist track writes removed by 026.
-- 026 hid internal columns (revoke all + grant select on public columns),
-- which also removed insert/update, so RLS artist policies and the review /
-- slug-hijack guard triggers (013/027/030) could never run for a signed-in
-- artist. Grant only insert/update/delete back to authenticated: RLS still
-- limits rows to the owner artist and triggers still force pending / block
-- slug hijack. Select stays column-restricted; anon gets nothing.
grant insert, update, delete on public.tracks to authenticated;
-- Owner policies referenced submitted_by / artists.owner_id, which 029/040
-- hide from authenticated; Postgres applies SELECT policies to UPDATE rows,
-- so artist writes were permission-denied. Check ownership via security
-- definer helpers instead of exposing those columns.
create or replace function public.is_track_submitter(p_track_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tracks where id = p_track_id and submitted_by = auth.uid());
$$;
revoke all on function public.is_track_submitter(uuid) from public;
grant execute on function public.is_track_submitter(uuid) to authenticated;
create or replace function public.is_artist_owner(p_artist_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.artists where id = p_artist_id and owner_id = auth.uid());
$$;
revoke all on function public.is_artist_owner(uuid) from public;
grant execute on function public.is_artist_owner(uuid) to authenticated;
-- submitted_by stays immutable for non-admins (trigger), forced on insert.
create or replace function public.tracks_force_submitter()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if not public.is_admin() then new.submitted_by := old.submitted_by; end if;
  elsif auth.uid() is not null and not public.is_admin() then
    new.submitted_by := auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists trg_tracks_force_submitter on public.tracks;
create trigger trg_tracks_force_submitter before insert or update on public.tracks
  for each row execute function public.tracks_force_submitter();
-- Owner-artist policies (artist edit of a published track must reach the
-- 027 requeue trigger, so update allows published in USING and WITH CHECK).
drop policy if exists "artists: owner update" on public.artists;
create policy "artists: owner update" on public.artists for update to authenticated
  using (public.is_artist_owner(id) and public.is_artist() and not public.is_blocked())
  with check (public.is_artist_owner(id) and public.is_artist() and not public.is_blocked());
drop policy if exists "tracks: owner artist insert" on public.tracks;
create policy "tracks: owner artist insert" on public.tracks for insert to authenticated
  with check (public.is_artist() and not public.is_blocked() and public.is_artist_owner(artist_id) and status in ('draft','scheduled') and plays = 0);
drop policy if exists "tracks: owner artist select" on public.tracks;
create policy "tracks: owner artist select" on public.tracks for select to authenticated
  using (public.is_track_submitter(id) or (public.is_artist() and public.is_artist_owner(artist_id)));
drop policy if exists "tracks: owner artist update" on public.tracks;
create policy "tracks: owner artist update" on public.tracks for update to authenticated
  using (public.is_artist() and not public.is_blocked() and public.is_artist_owner(artist_id) and status in ('draft','scheduled','published'))
  with check (public.is_artist() and not public.is_blocked() and public.is_artist_owner(artist_id) and status in ('draft','scheduled','published'));
drop policy if exists "tracks: owner artist delete" on public.tracks;
create policy "tracks: owner artist delete" on public.tracks for delete to authenticated
  using (public.is_artist() and public.is_artist_owner(artist_id) and status in ('draft','scheduled') and not public.is_blocked());
drop policy if exists "albums: owner artist insert" on public.albums;
create policy "albums: owner artist insert" on public.albums for insert to authenticated
  with check (public.is_artist() and public.is_artist_owner(artist_id) and status in ('draft','scheduled') and not public.is_blocked());
drop policy if exists "albums: owner artist update" on public.albums;
create policy "albums: owner artist update" on public.albums for update to authenticated
  using (public.is_artist() and public.is_artist_owner(artist_id) and status in ('draft','scheduled') and not public.is_blocked())
  with check (public.is_artist() and public.is_artist_owner(artist_id) and status in ('draft','scheduled') and not public.is_blocked());
drop policy if exists "albums: owner artist delete" on public.albums;
create policy "albums: owner artist delete" on public.albums for delete to authenticated
  using (public.is_artist() and public.is_artist_owner(artist_id) and status in ('draft','scheduled') and not public.is_blocked());
drop policy if exists "albums: owner artist select" on public.albums;
create policy "albums: owner artist select" on public.albums for select to authenticated
  using (public.is_artist() and public.is_artist_owner(artist_id) and not public.is_blocked());
drop policy if exists "lyrics: owner artist insert" on public.lyrics;
create policy "lyrics: owner artist insert" on public.lyrics for insert to authenticated
  with check (public.is_artist() and exists (select 1 from public.tracks t where t.id = lyrics.track_id and public.is_artist_owner(t.artist_id) and t.status in ('draft','scheduled')) and not public.is_blocked());
drop policy if exists "lyrics: owner artist update" on public.lyrics;
create policy "lyrics: owner artist update" on public.lyrics for update to authenticated
  using (public.is_artist() and exists (select 1 from public.tracks t where t.id = lyrics.track_id and public.is_artist_owner(t.artist_id) and t.status in ('draft','scheduled')) and not public.is_blocked())
  with check (public.is_artist() and exists (select 1 from public.tracks t where t.id = lyrics.track_id and public.is_artist_owner(t.artist_id) and t.status in ('draft','scheduled')) and not public.is_blocked());
drop policy if exists "lyrics: owner artist delete" on public.lyrics;
create policy "lyrics: owner artist delete" on public.lyrics for delete to authenticated
  using (public.is_artist() and exists (select 1 from public.tracks t where t.id = lyrics.track_id and public.is_artist_owner(t.artist_id) and t.status in ('draft','scheduled')) and not public.is_blocked());
drop policy if exists "lyrics: owner artist select" on public.lyrics;
create policy "lyrics: owner artist select" on public.lyrics for select to authenticated
  using (public.is_artist() and exists (select 1 from public.tracks t where t.id = lyrics.track_id and public.is_artist_owner(t.artist_id)) and not public.is_blocked());
drop policy if exists "track_preview_tokens: artist insert" on public.track_preview_tokens;
create policy "track_preview_tokens: artist insert" on public.track_preview_tokens for insert to authenticated
  with check (public.is_artist() and exists (select 1 from public.tracks t where t.id = track_preview_tokens.track_id and public.is_artist_owner(t.artist_id)) and not public.is_blocked());

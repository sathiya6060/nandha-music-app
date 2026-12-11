-- ============================================================================
-- 030_slug_hijack_guard.sql (10 Dec 2026) — review follow-up
--
-- 028 stopped a rename from OVERWRITING another track's redirect, but a
-- new or renamed track could still take a slug that is another track's
-- OLD slug (still in slug_redirects). Old shared links to that slug then
-- opened the impostor. Fix: a non-admin may not use a slug that is an
-- existing redirect of a different track. Admins may (deliberate reuse);
-- the stale redirect is then removed so it can never shadow the new owner.
-- IDEMPOTENT. Safe to apply at any time (no column/grant changes).
-- ============================================================================
create or replace function public.tracks_slug_hijack_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
begin
  if tg_op = 'UPDATE' and new.slug is not distinct from old.slug then
    return new;
  end if;
  select track_id into v_owner from public.slug_redirects where old_slug = new.slug;
  if v_owner is null or v_owner = new.id then
    return new;
  end if;
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'slug_reserved' using errcode = '23505',
      hint = 'This slug is an old link of another track.';
  end if;
  delete from public.slug_redirects where old_slug = new.slug;
  return new;
end;
$$;
drop trigger if exists trg_tracks_slug_hijack_guard on public.tracks;
create trigger trg_tracks_slug_hijack_guard
before insert or update of slug on public.tracks
for each row execute function public.tracks_slug_hijack_guard();

-- Verify: as an artist, insert a track whose slug equals another
-- track's slug_redirects.old_slug -> ERROR slug_reserved (23505).

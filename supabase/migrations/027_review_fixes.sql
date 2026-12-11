-- ============================================================================
-- 027_review_fixes.sql (10 Dec 2026) — full code review batch
-- IDEMPOTENT. APPLY after 026: Supabase dashboard -> SQL Editor -> Run.
-- ============================================================================

-- A. delete-account: user playlists were ON DELETE SET NULL, so a
--    deleted account left its private playlists behind. Cascade them.
alter table public.playlists drop constraint if exists playlists_owner_id_fkey;
alter table public.playlists
  add constraint playlists_owner_id_fkey
  foreign key (owner_id) references auth.users (id) on delete cascade;

-- B. record_audio_mint race: parallel mints all passed the 60/hr cap.
--    Serialise per user (same pattern as record_play) and restore the
--    documented >200/hr auto-flag.
create or replace function public.record_audio_mint(
  p_user_id uuid,
  p_track_id uuid,
  p_file_name text,
  p_expires_in_seconds integer
)
returns table (allowed boolean, hour_count integer, flagged boolean, deduped boolean)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_count integer;
begin
  if p_user_id is null then
    raise exception 'user_required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 25));
  select coalesce(sum(m.count), 0)::integer into v_count
    from public.audio_mints m
    where m.user_id = p_user_id
      and m.minute_bucket >= date_trunc('minute', now() - interval '1 hour');
  if exists (
    select 1 from public.audio_mint_log l
    where l.user_id = p_user_id and l.track_id = p_track_id
      and l.minted_at >= now() - interval '60 seconds'
  ) then
    return query select true, v_count, false, true;
    return;
  end if;
  if v_count >= 60 then
    if v_count >= 200 then
      insert into public.audio_mint_flags (user_id, hour_bucket, mint_count)
      values (p_user_id, date_trunc('hour', now()), v_count)
      on conflict (user_id, hour_bucket) do update set mint_count = excluded.mint_count;
    end if;
    -- count refused attempts too, so hammering reaches the flag
    insert into public.audio_mints (user_id, minute_bucket, count)
    values (p_user_id, date_trunc('minute', now()), 1)
    on conflict (user_id, minute_bucket)
    do update set count = public.audio_mints.count + 1;
    return query select false, v_count, v_count >= 200, false;
    return;
  end if;
  insert into public.audio_mints (user_id, minute_bucket, count)
  values (p_user_id, date_trunc('minute', now()), 1)
  on conflict (user_id, minute_bucket)
  do update set count = public.audio_mints.count + 1;
  insert into public.audio_mint_log (user_id, track_id, file_name, expires_in_seconds)
  values (p_user_id, p_track_id, p_file_name, p_expires_in_seconds);
  return query select true, v_count + 1, false, false;
end;
$$;
revoke execute on function public.record_audio_mint(uuid, uuid, text, integer) from public;
grant execute on function public.record_audio_mint(uuid, uuid, text, integer) to service_role;

-- C. Artist edits an APPROVED / SCHEDULED track -> cron published
--    unreviewed content. Any artist (non-admin) content change on a
--    non-draft or approved row sends it back to draft + pending review.
create or replace function public.tracks_artist_edit_requeue()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if (old.status <> 'draft' or old.review_status = 'approved')
     and (new.audio_128_url is distinct from old.audio_128_url
       or new.audio_320_url is distinct from old.audio_320_url
       or new.cover_url is distinct from old.cover_url
       or new.title_en is distinct from old.title_en
       or new.title_ta is distinct from old.title_ta
       or new.description is distinct from old.description
       or new.story is distinct from old.story) then
    new.status := 'draft';
    new.review_status := 'pending';
  end if;
  -- C2: artists cannot forge the submitter.
  if tg_op = 'UPDATE' then
    new.submitted_by := old.submitted_by;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_tracks_artist_edit_requeue on public.tracks;
create trigger trg_tracks_artist_edit_requeue
before update on public.tracks
for each row execute function public.tracks_artist_edit_requeue();

create or replace function public.tracks_force_submitter()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.submitted_by := auth.uid();
  end if;
  return new;
end;
$$;
drop trigger if exists trg_tracks_force_submitter on public.tracks;
create trigger trg_tracks_force_submitter
before insert on public.tracks
for each row execute function public.tracks_force_submitter();

-- D. Internal review columns hidden from every non-owner (026 covered
--    anon only). authenticated gets the public column list; admins and
--    owner artists read review fields through admin/owner code paths
--    that use the same table — so keep table SELECT for authenticated
--    but expose review_note only via a definer view would be a feature.
--    Minimal, safe fix: none here (documented gap, see FIXES).

-- E. Preview tokens: cap artist-chosen lifetime to 30 days.
alter table public.track_preview_tokens
  drop constraint if exists track_preview_tokens_max_ttl;
alter table public.track_preview_tokens
  add constraint track_preview_tokens_max_ttl
  check (expires_at <= created_at + interval '31 days') not valid;

-- F. Covers bucket: raster images only, server-side (extension check
--    alone let HTML/SVG into a public bucket).
update storage.buckets
   set allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif']
 where id = 'covers';

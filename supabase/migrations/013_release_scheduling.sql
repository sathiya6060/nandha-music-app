-- ============================================================================
-- Nandha Music — 013_release_scheduling.sql (item 17, 29 Nov 2026)
--
-- Release scheduling that actually publishes + draft preview links +
-- artist self-service review queue + 404-safe slugs on rename.
--
--   * tracks.review_status / review_note / reviewed_at / reviewed_by /
--     submitted_by — the artist review queue. Admin-created tracks
--     default to 'approved' (existing rows keep working); artist
--     submissions arrive as 'pending' (enforced by the guard trigger
--     below, not by trusting the client).
--   * public.slug_redirects + trigger — when a track is renamed, the
--     old slug keeps redirecting to the track instead of 404ing.
--   * public.track_preview_tokens + validate_preview_token() — signed,
--     expiring draft-preview links (admin / owning artist only).
--   * Storage policies for artist submission uploads under
--     audio/submissions/ + covers/submissions/ (artists may NOT write
--     the live audio/ paths — the admin move on approve relocates the
--     file, because get-audio-url only mints for the exact stored
--     audio/<file>.mp3 path).
--
-- Apply in the Supabase SQL Editor (morning dashboard step) BEFORE the
-- item-17 deploy is treated as live: the app code fails LOUD (never
-- silently) when these columns/tables are missing, and the
-- publish-scheduled Edge Function needs the review columns for nothing
-- — it only flips status — but the preview/review UI does.
-- Idempotent — re-running is safe.
-- Free tier only: no pg_cron (Pro-gated). The scheduler is the
-- `publish-scheduled` Edge Function + a GitHub Actions schedule; see
-- docs/release-scheduling.md for the morning wiring.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Review queue columns on tracks.
-- ---------------------------------------------------------------------------
alter table public.tracks
  add column if not exists review_status text not null default 'approved'
    check (review_status in ('pending', 'approved', 'rejected')),
  add column if not exists review_note text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users (id) on delete set null,
  add column if not exists submitted_by uuid references auth.users (id) on delete set null;

-- Review queue lookup: pending submissions only.
create index if not exists idx_tracks_review_pending
  on public.tracks (created_at desc)
  where review_status = 'pending';

-- Scheduler lookup: due scheduled tracks only.
create index if not exists idx_tracks_scheduled_due
  on public.tracks (scheduled_at)
  where status = 'scheduled';

-- ---------------------------------------------------------------------------
-- 2. Review guard: artists submit into the queue, they never publish.
--    Admins (is_admin) and the service role (auth.uid() IS NULL — the
--    publish-scheduled Edge Function) are untouched. A non-admin
--    INSERT is forced to draft + pending; a non-admin UPDATE cannot
--    touch the review columns and cannot flip a track to
--    scheduled/published (clamped back to draft). The existing
--    "tracks: owner artist all" RLS policy stays as-is — this trigger
--    is the value-level guard RLS cannot express.
-- ---------------------------------------------------------------------------
create or replace function public.tracks_review_guard()
returns trigger
language plpgsql
as $$
begin
  -- Service role / no JWT (Edge Functions) and admins bypass.
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'draft';
    new.review_status := 'pending';
    new.review_note := null;
    new.reviewed_at := null;
    new.reviewed_by := null;
    return new;
  end if;
  -- UPDATE: review columns are admin-only; status stays draft.
  new.review_status := old.review_status;
  new.review_note := old.review_note;
  new.reviewed_at := old.reviewed_at;
  new.reviewed_by := old.reviewed_by;
  if new.status in ('scheduled', 'published') then
    new.status := 'draft';
  end if;
  return new;
end;
$$;

drop trigger if exists tracks_review_guard on public.tracks;
create trigger tracks_review_guard
  before insert or update on public.tracks
  for each row execute function public.tracks_review_guard();

-- ---------------------------------------------------------------------------
-- 3. Slug redirects: old slugs keep working after a rename.
-- ---------------------------------------------------------------------------
create table if not exists public.slug_redirects (
  old_slug text primary key,
  track_id uuid not null references public.tracks (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.slug_redirects enable row level security;

-- Anyone may READ a redirect (old slugs are public links); only the
-- SECURITY DEFINER trigger below ever writes one — no insert/update/
-- delete policy exists, so a client cannot forge redirects.
drop policy if exists "slug_redirects: public read" on public.slug_redirects;
create policy "slug_redirects: public read"
  on public.slug_redirects for select
  to anon, authenticated
  using (true);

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
    on conflict (old_slug) do update set track_id = excluded.track_id;
  end if;
  return new;
end;
$$;

drop trigger if exists tracks_slug_redirect on public.tracks;
create trigger tracks_slug_redirect
  before update of slug on public.tracks
  for each row execute function public.tracks_slug_redirect();

-- ---------------------------------------------------------------------------
-- 4. Draft preview tokens: signed, expiring, single-track links.
--    The token is a random uuid; the track row is returned ONLY through
--    validate_preview_token() below, so tokens can never be listed.
-- ---------------------------------------------------------------------------
create table if not exists public.track_preview_tokens (
  token uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.tracks (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_preview_tokens_track
  on public.track_preview_tokens (track_id, expires_at desc);

alter table public.track_preview_tokens enable row level security;

-- Admins manage all tokens.
drop policy if exists "track_preview_tokens: admin all" on public.track_preview_tokens;
create policy "track_preview_tokens: admin all"
  on public.track_preview_tokens for all
  using (public.is_admin());

-- The owning artist may mint a token for their own track, and read
-- back the token their insert just created (insert...returning).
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
  );

drop policy if exists "track_preview_tokens: artist select" on public.track_preview_tokens;
create policy "track_preview_tokens: artist select"
  on public.track_preview_tokens for select
  to authenticated
  using (
    public.is_artist() and exists (
      select 1 from public.tracks t
      join public.artists a on a.id = t.artist_id
      where t.id = track_preview_tokens.track_id
        and a.owner_id = auth.uid()
    )
  );

-- Validate a token: returns the track's public preview fields, or no
-- rows when the token is unknown or expired. SECURITY DEFINER so the
-- check itself is not blocked by RLS on the token table.
create or replace function public.validate_preview_token(p_token uuid)
returns table (
  track_id uuid,
  slug text,
  title_en text,
  title_ta text,
  artist_name text,
  genre text,
  cover_url text,
  duration_sec integer,
  status text,
  release_date date,
  expires_at timestamptz
)
language sql
security definer
stable
set search_path = public
as $$
  select t.id, t.slug, t.title_en, t.title_ta, a.name, t.genre,
         t.cover_url, t.duration_sec, t.status, t.release_date,
         tok.expires_at
  from public.track_preview_tokens tok
  join public.tracks t on t.id = tok.track_id
  left join public.artists a on a.id = t.artist_id
  where tok.token = p_token
    and tok.expires_at > now();
$$;

revoke all on function public.validate_preview_token(uuid) from public;
grant execute on function public.validate_preview_token(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Artist submission uploads (storage): artists may write ONLY under
--    the submissions/ prefixes. The live audio/<slug>.mp3 paths stay
--    admin-only, so a submission can never overwrite a published
--    track's audio; the admin move on approve relocates the file.
-- ---------------------------------------------------------------------------
drop policy if exists "audio: artist submission insert" on storage.objects;
create policy "audio: artist submission insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'audio'
    and public.is_artist()
    and name like 'audio/submissions/%'
  );

drop policy if exists "covers: artist submission insert" on storage.objects;
create policy "covers: artist submission insert"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'covers'
    and public.is_artist()
    and name like 'covers/submissions/%'
  );

-- Verify (expect: review_status 'pending' count 0 on existing rows;
-- no rows in slug_redirects / track_preview_tokens yet):
--   select count(*) from public.tracks where review_status = 'pending';
--   select count(*) from public.slug_redirects;
--   select count(*) from public.track_preview_tokens;

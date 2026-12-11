-- ============================================================================
-- Nandha Music — 034_site_settings.sql (10 Dec 2026)
--
-- Why: Admin → Site Settings (bio, announcement, Artist Pick, press
-- photos, contact email, link preview image) and the Song of the Day
-- override were stored in the ADMIN'S browser only (localStorage via
-- src/lib/adminStore.js). Visitors on any other device never saw them.
-- This migration adds one small global key/value table so both are
-- shared by every visitor.
--
-- Shape: one row per key. Only two keys exist:
--   'site'        -> the site settings object
--   'song_of_day' -> { date: <Date.toDateString()>, trackId }
-- value must be a JSON object under 32 KB (pg_column_size guard), so a
-- stray huge payload (e.g. a data: URL photo) is refused server-side.
-- The client validates every field again on read (adminStore.js
-- sanitizeSiteSettings / sanitizeSongOfDay) — the DB only guards shape.
--
-- Access:
--   * Read: anon + authenticated may SELECT every row (these settings
--     are public by nature — they are shown on public pages).
--   * Write: authenticated holds INSERT/UPDATE/DELETE, but the only
--     write policy requires public.is_admin() AND NOT public.is_blocked()
--     (USING and WITH CHECK). A non-admin's insert is refused by RLS; a
--     non-admin's update/delete matches zero rows. anon cannot write.
--   * updated_at / updated_by are set by a BEFORE trigger from now() /
--     auth.uid() — the client can never choose the author.
--
-- Audit: an AFTER trigger logs every change through the existing
-- public.log_admin_action() (012). The admin_audit_log CHECKs (012/020)
-- do not allow a 'settings.*' action or a 'settings' entity, and this
-- migration deliberately does not widen them; the entries use the
-- allowed pair action 'artist.update' / entity 'artist' (the settings
-- are the artist's EPK + home page) with details.event = 'site_settings'
-- so the Audit Log view can tell them apart. The log call only runs for
-- an admin caller (log_admin_action raises for anyone else); a
-- service-role / SQL-editor write (no admin JWT) is not logged.
--
-- Client: src/lib/adminStore.js (fetchSiteSettings / saveSiteSettings /
-- fetchSongOfDay / saveSongOfDay). Until this migration is applied the
-- read fails and the client falls back to the browser copy and says so;
-- a save fails with an honest "Save failed" error.
--
-- Idempotent: if not exists / create or replace / drop ... if exists.
-- NOT VERIFIED against a live database by the authoring agent; run
-- supabase/tests/034_site_settings.test.sql after applying.
-- Depends on: 001 (is_admin), 007/019 (is_blocked), 012/020 (audit log).
-- ============================================================================

create table if not exists public.site_settings (
  key text primary key check (key in ('site', 'song_of_day')),
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now(),
  updated_by uuid references auth.users(id) on delete set null,
  constraint site_settings_value_object check (jsonb_typeof(value) = 'object'),
  constraint site_settings_value_size check (pg_column_size(value) < 32768)
);

alter table public.site_settings enable row level security;

drop policy if exists "site_settings: public read" on public.site_settings;
create policy "site_settings: public read"
  on public.site_settings for select
  to anon, authenticated
  using (true);

drop policy if exists "site_settings: admin write" on public.site_settings;
create policy "site_settings: admin write"
  on public.site_settings for all
  to authenticated
  using (public.is_admin() and not public.is_blocked())
  with check (public.is_admin() and not public.is_blocked());

-- Supabase default privileges hand new tables to anon/authenticated;
-- strip them, then give back exactly what the client uses.
revoke all on table public.site_settings from anon, authenticated;
grant select on table public.site_settings to anon, authenticated;
grant insert, update, delete on table public.site_settings to authenticated;

-- ---------------------------------------------------------------------------
-- BEFORE trigger: stamp updated_at / updated_by server-side.
-- ---------------------------------------------------------------------------
create or replace function public.site_settings_stamp()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

revoke all on function public.site_settings_stamp() from public, anon, authenticated;

drop trigger if exists trg_site_settings_stamp on public.site_settings;
create trigger trg_site_settings_stamp
before insert or update on public.site_settings
for each row execute function public.site_settings_stamp();

-- ---------------------------------------------------------------------------
-- AFTER trigger: one audit row per change (admin callers only).
-- details: { event: 'site_settings', key, op, changed_fields[, track_id] }
-- ---------------------------------------------------------------------------
create or replace function public.site_settings_audit()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  _key text;
  _old jsonb := '{}'::jsonb;
  _new jsonb := '{}'::jsonb;
  _changed jsonb;
  _details jsonb;
begin
  if not public.is_admin() then
    return null;
  end if;
  if tg_op = 'DELETE' then
    _key := old.key;
    _old := coalesce(old.value, '{}'::jsonb);
  elsif tg_op = 'UPDATE' then
    _key := new.key;
    _old := coalesce(old.value, '{}'::jsonb);
    _new := coalesce(new.value, '{}'::jsonb);
  else
    _key := new.key;
    _new := coalesce(new.value, '{}'::jsonb);
  end if;

  select coalesce(jsonb_agg(k order by k), '[]'::jsonb) into _changed
  from (
    select jsonb_object_keys(_new) as k
    union
    select jsonb_object_keys(_old)
  ) s
  where k <> 'updatedAt'
    and (_new -> k) is distinct from (_old -> k);

  _details := jsonb_build_object(
    'event', 'site_settings',
    'key', _key,
    'op', lower(tg_op),
    'changed_fields', _changed
  );
  if _key = 'song_of_day' and (_new ->> 'trackId') is not null then
    _details := _details || jsonb_build_object('track_id', left(_new ->> 'trackId', 200));
  end if;

  perform public.log_admin_action('artist.update', 'artist', _key, _details);
  return null;
end;
$$;

revoke all on function public.site_settings_audit() from public, anon, authenticated;

drop trigger if exists trg_site_settings_audit on public.site_settings;
create trigger trg_site_settings_audit
after insert or update or delete on public.site_settings
for each row execute function public.site_settings_audit();

-- Verify:
--   select policyname, cmd, roles, qual, with_check from pg_policies
--     where schemaname = 'public' and tablename = 'site_settings';
--   -- As anon: select * from site_settings -> rows; insert -> 42501.
--   -- As a non-admin JWT: insert -> RLS error; update -> 0 rows.
--   -- As the admin JWT: upsert key 'site' -> ok, updated_by = admin,
--   -- and an 'artist.update' row with details.event = 'site_settings'
--   -- appears in /admin/audit-log.

-- ============================================================================
-- 011_previews_bucket.sql — public "previews" bucket for guest 5s clips
-- (PR #20, 29 Nov 2026: the guest 5s gate is now a real control — guests
-- play a pre-cut 5s preview file from this public bucket and NEVER call
-- get-audio-url, which now requires a verified user JWT for full mints.)
--
-- Buckets:
--   previews (public): one 5s mp3 per published track, flat layout
--          `<audio-basename>-preview.mp3` (e.g.
--          `malaiyoram-veesiya-kaatre-preview.mp3`). Reads are public
--          getPublicUrl()-style links rendered as the <audio> src.
--          Writes are admin-only (same rule as covers, 006).
--
-- IDEMPOTENT: bucket insert is ON CONFLICT DO NOTHING; every policy is
-- dropped before it is created. Safe to re-run.
--
-- APPLY: Supabase dashboard → SQL Editor → paste → Run. Then upload the
-- 4 clips from ~/workspace/preview-clips/ via Dashboard → Storage →
-- previews bucket (admin upload): vaazhvinil-orumurayenum-preview.mp3,
-- malaiyoram-veesiya-kaatre-preview.mp3, marakka-mudiyuma-preview.mp3,
-- test-song-preview.mp3 — each exactly 5.00s (ffmpeg -t 5, 128k).
-- Verify afterwards:
--   select id, name, public from storage.buckets where id = 'previews';
--   -- and a public GET of
--   -- /storage/v1/object/public/previews/vaazhvinil-orumurayenum-preview.mp3
--   -- returns 200 with content-type audio/mpeg.
-- ============================================================================

insert into storage.buckets (id, name, public)
values ('previews', 'previews', true)
on conflict (id) do nothing;

-- -- previews bucket (public read, admin-only write). ----------------------
drop policy if exists "previews: public read" on storage.objects;
drop policy if exists "previews: admin insert" on storage.objects;
drop policy if exists "previews: admin update" on storage.objects;
drop policy if exists "previews: admin delete" on storage.objects;

create policy "previews: public read"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'previews');

create policy "previews: admin insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'previews' and public.is_admin());

create policy "previews: admin update"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'previews' and public.is_admin())
  with check (bucket_id = 'previews' and public.is_admin());

create policy "previews: admin delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'previews' and public.is_admin());

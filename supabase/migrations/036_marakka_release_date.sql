-- 036: Marakka Mudiyuma true release date for SEO datePublished.
-- Source: Spotify for Artists Releases tab check (recorded 26/29 Nov
-- 2026): "Marakka Mudiyuma" first released 19 Jun 2026
-- (track 03iVuuN3X1KLH1UefQeVom). DB release_date was null, so the
-- MusicRecording schema omitted datePublished. Idempotent: only
-- fills a null date, never overwrites an admin-set value.
-- Malaiyoram Veesiya Kaatre intentionally NOT set: its store release
-- is planned 26 Dec 2026 (RouteNote In Review); a future release_date
-- would hide the published track behind the release gate.

update public.tracks
set release_date = date '2026-06-19'
where slug = 'marakka-mudiyuma'
  and release_date is null;

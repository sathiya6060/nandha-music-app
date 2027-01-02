-- supabase/tests/013_release_scheduling.test.sql (gate-rules PR, 2 Jan 2027)
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000a001') on conflict do nothing;
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-00000000a001', 'artist') on conflict do nothing;
select plan(7);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000a001', 'artist-a@test.local'),
  ('00000000-0000-0000-0000-00000000a002', 'artist-b@test.local') on conflict do nothing;

insert into public.artists (id, name, owner_id) values
  ('00000000-0000-0000-0000-0000000000a1', 'Artist A', '00000000-0000-0000-0000-00000000a001'),
  ('00000000-0000-0000-0000-0000000000a2', 'Artist B', '00000000-0000-0000-0000-00000000a002');

set local role service_role;
insert into public.tracks (id, slug, title_en, artist_id, status, review_status, duration_sec)
values ('00000000-0000-0000-0000-0000000000b1', 'guard-fixture', 'Guard Fixture', '00000000-0000-0000-0000-0000000000a1', 'published', 'approved', 60);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000a001","role":"authenticated"}';

insert into public.tracks (id, slug, title_en, artist_id, status, review_status, submitted_by, duration_sec)
values ('00000000-0000-0000-0000-0000000000b2', 'artist-new-track', 'Artist New Track', '00000000-0000-0000-0000-0000000000a1', 'published', 'approved', '00000000-0000-0000-0000-00000000a001', 60);

select is(
  (select status from public.tracks where id = '00000000-0000-0000-0000-0000000000b2'),
  'draft',
  'tracks_review_guard: non-admin INSERT is forced to draft regardless of requested status'
);
reset role;
select is(
  (select review_status from public.tracks where id = '00000000-0000-0000-0000-0000000000b2'),
  'pending',
  'tracks_review_guard: non-admin INSERT is forced to review_status=pending'
);

update public.tracks
   set review_status = 'approved', status = 'published'
 where id = '00000000-0000-0000-0000-0000000000b2';

reset role;
select is(
  (select review_status from public.tracks where id = '00000000-0000-0000-0000-0000000000b2'),
  'pending',
  'tracks_review_guard: non-admin UPDATE cannot self-approve its own pending submission'
);

select is(
  (select status from public.tracks where id = '00000000-0000-0000-0000-0000000000b2'),
  'draft',
  'tracks_review_guard: non-admin UPDATE cannot set status to published (clamped back to draft)'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000a002","role":"authenticated"}';
select throws_ok(
  $$ insert into public.track_preview_tokens (track_id, expires_at)
     values ('00000000-0000-0000-0000-0000000000b1', now() + interval '1 day') $$,
  '42501',
  null,
  'track_preview_tokens: artist B cannot mint a preview token for artist A''s track (RLS denies)'
);

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000a001","role":"authenticated"}';
select lives_ok(
  $$ insert into public.track_preview_tokens (track_id, expires_at)
     values ('00000000-0000-0000-0000-0000000000b1', now() + interval '1 day') $$,
  'track_preview_tokens: the owning artist CAN mint a preview token for their own track'
);

reset role;
select is_empty(
  $$ select * from public.validate_preview_token('ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid) $$,
  'validate_preview_token: an unknown token returns no rows'
);

select * from finish();
rollback;

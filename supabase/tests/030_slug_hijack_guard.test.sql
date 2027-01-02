-- supabase/tests/030_slug_hijack_guard.test.sql (gate-rules PR, 2 Jan 2027)
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000e001') on conflict do nothing;
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-00000000e001', 'artist') on conflict do nothing;
select plan(3);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000e001', 'artist-e@test.local') on conflict do nothing;
insert into public.artists (id, name, owner_id) values ('00000000-0000-0000-0000-0000000000e1', 'Artist E', '00000000-0000-0000-0000-00000000e001');

set local role service_role;
insert into public.tracks (id, slug, title_en, artist_id, status, review_status, duration_sec)
values ('00000000-0000-0000-0000-0000000000f1', 'old-name', 'Track One', '00000000-0000-0000-0000-0000000000e1', 'published', 'approved', 60);
update public.tracks set slug = 'new-name' where id = '00000000-0000-0000-0000-0000000000f1';

select is(
  (select track_id from public.slug_redirects where old_slug = 'old-name'),
  '00000000-0000-0000-0000-0000000000f1'::uuid,
  'fixture sanity check: renaming track 1 created a slug_redirects row pointing back at it'
);

insert into public.tracks (id, slug, title_en, artist_id, status, review_status, duration_sec, submitted_by)
values ('00000000-0000-0000-0000-0000000000f2', 'temp-slug-2', 'Track Two', '00000000-0000-0000-0000-0000000000e1', 'draft', 'pending', 60, '00000000-0000-0000-0000-00000000e001');
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000e001","role":"authenticated"}';

select throws_ok(
  $$ update public.tracks set slug = 'old-name' where id = '00000000-0000-0000-0000-0000000000f2' $$,
  '23505',
  'slug_reserved',
  'tracks_slug_hijack_guard: a non-admin cannot claim a slug that is another track''s old redirect (hijack blocked)'
);

reset role;
set local role service_role;
reset request.jwt.claims;
update public.tracks set slug = 'old-name' where id = '00000000-0000-0000-0000-0000000000f2';

select is(
  (select count(*)::integer from public.slug_redirects where old_slug = 'old-name'),
  0,
  'tracks_slug_hijack_guard: an admin reusing the slug removes the stale redirect so it cannot shadow the new owner'
);

select * from finish();
rollback;

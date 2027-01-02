-- supabase/tests/027_review_fixes.test.sql (gate-rules PR, 2 Jan 2027)
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000c001') on conflict do nothing;
insert into public.user_roles (user_id, role) values ('00000000-0000-0000-0000-00000000c001', 'artist') on conflict do nothing;
select plan(4);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000c001', 'artist-c@test.local'),
  ('00000000-0000-0000-0000-00000000c002', 'listener-c@test.local') on conflict do nothing;

insert into public.artists (id, name, owner_id) values
  ('00000000-0000-0000-0000-0000000000c1', 'Artist C', '00000000-0000-0000-0000-00000000c001');

set local role service_role;
insert into public.tracks (id, slug, title_en, artist_id, status, review_status, submitted_by, duration_sec)
values ('00000000-0000-0000-0000-0000000000d1', 'mint-fixture', 'Mint Fixture', '00000000-0000-0000-0000-0000000000c1', 'published', 'approved', '00000000-0000-0000-0000-00000000c001', 60);
reset role;

set local role service_role;
do $$
declare
  i integer;
  v_allowed boolean;
  v_allowed_count integer := 0;
begin
  for i in 1..65 loop
    select allowed into v_allowed from public.record_audio_mint(
      '00000000-0000-0000-0000-00000000c002'::uuid,
      md5(i::text)::uuid,
      format('file-%s.mp3', i),
      3600
    );
    if v_allowed then v_allowed_count := v_allowed_count + 1; end if;
    perform pg_sleep(0.01);
  end loop;
  perform set_config('nandha_test.allowed_count', v_allowed_count::text, true);
end $$;

select ok(
  current_setting('nandha_test.allowed_count')::integer <= 60,
  'record_audio_mint: per-user hourly count never exceeds the 60/hr cap even across many sequential calls'
);
select ok(
  current_setting('nandha_test.allowed_count')::integer >= 1,
  'record_audio_mint: at least the first call within the window is allowed (sanity check the function runs)'
);
reset role;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-00000000c001","role":"authenticated"}';

update public.tracks set submitted_by = '00000000-0000-0000-0000-00000000c002' where id = '00000000-0000-0000-0000-0000000000d1';
reset role;

select is(
  (select submitted_by from public.tracks where id = '00000000-0000-0000-0000-0000000000d1'),
  '00000000-0000-0000-0000-00000000c001'::uuid,
  'tracks_artist_edit_requeue: non-admin UPDATE cannot forge submitted_by away from the real submitter'
);

update public.tracks
   set title_en = 'Mint Fixture (edited)'
 where id = '00000000-0000-0000-0000-0000000000d1';

reset role;
select is(
  (select review_status from public.tracks where id = '00000000-0000-0000-0000-0000000000d1'),
  'pending',
  'tracks_artist_edit_requeue: a content edit by the owning artist on an approved/published track requeues it for review'
);

select * from finish();
rollback;

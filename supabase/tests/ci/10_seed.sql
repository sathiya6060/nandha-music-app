-- Seed rows the SQL tests expect to find (they pick an existing artist,
-- an admin and a non-admin listener). Local/CI only — never run on a real
-- project.
insert into public.artists (name) values ('CI Seed Artist');
insert into auth.users (id, email, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'ci-admin@example.invalid', now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'ci-listener@example.invalid', now());
insert into public.profiles (id, email)
  values ('bbbbbbbb-0000-0000-0000-000000000002', 'ci-listener@example.invalid')
  on conflict (id) do nothing;
insert into public.user_roles (user_id, role)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'admin');
insert into public.profiles (id, email, role, blocked)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'ci-admin@example.invalid', 'admin', false)
  on conflict (id) do update set role = 'admin', blocked = false;
update public.profiles set blocked = false
  where id = 'bbbbbbbb-0000-0000-0000-000000000002';

-- Minimal Supabase stand-in for a throwaway Postgres (CI / local only).
do $$
declare r text;
begin
  foreach r in array array['anon','authenticated','supabase_admin'] loop
    if not exists (select 1 from pg_roles where rolname = r) then
      execute format('create role %I nologin', r);
    end if;
  end loop;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator noinherit login;
  end if;
end $$;
grant anon, authenticated, service_role to postgres;
create extension if not exists pgcrypto; create extension if not exists pg_trgm;
create schema auth; 
create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}', created_at timestamptz default now());
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(auth.jwt()->>'role','anon') $$;
grant usage on schema auth to anon, authenticated, service_role, public;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name,'/') $$;
grant usage on schema storage to anon, authenticated, service_role;
grant all on all tables in schema storage to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

-- pgTAP shim (CI only): plain postgres:16 has no pgTAP extension, but
-- tests 013/027/030 use plan/is/ok/lives_ok/throws_ok/finish/is_empty.
-- Same signatures; a failed assertion RAISES so psql ON_ERROR_STOP fails
-- the job -- never a silent pass. Real pgTAP (Supabase) is untouched:
-- this file only runs in CI against the plain postgres service.
create or replace function public.plan(integer) returns text language sql as $$ select '1..' || $1 $$;
create or replace function public.finish() returns setof text language sql as $$ select 'ok - finish' $$;
create or replace function public.ok(boolean, text) returns text language plpgsql as $$
begin
  if $1 is distinct from true then raise exception 'not ok - %', $2; end if;
  return 'ok - ' || $2;
end $$;
create or replace function public.is(anyelement, anyelement, text) returns text language plpgsql as $$
begin
  if $1 is distinct from $2 then raise exception 'not ok - % (got %, want %)', $3, $1, $2; end if;
  return 'ok - ' || $3;
end $$;
create or replace function public.lives_ok(text, text) returns text language plpgsql as $$
begin
  execute $1;
  return 'ok - ' || $2;
exception when others then
  raise exception 'not ok - % (threw %: %)', $2, sqlstate, sqlerrm;
end $$;
create or replace function public.throws_ok(text, text, text) returns text language plpgsql as $$
begin
  execute $1;
  raise exception 'not ok - % (no error thrown, want sqlstate %)', $3, $2;
exception when others then
  if sqlstate = $2 then return 'ok - ' || $3; end if;
  raise exception 'not ok - % (threw sqlstate %, want %: %)', $3, sqlstate, $2, sqlerrm;
end $$;
-- Fix (2 Jan 2027, PR #252 CI-green follow-up): 013_release_scheduling.test.sql
-- calls is_empty(sql_text, description) (real pgTAP signature) but this
-- shim never defined it, so the sql CI job failed with an undefined-
-- function error on that one assertion. Added with the same raise-on-
-- failure contract as every other shimmed assertion above.
create or replace function public.is_empty(text, text) returns text language plpgsql as $$
declare
  v_count integer;
begin
  execute format('select count(*) from (%s) as _is_empty_check', $1) into v_count;
  if v_count <> 0 then raise exception 'not ok - % (expected 0 rows, got %)', $2, v_count; end if;
create or replace function public.throws_ok(text, text, text, text) returns text language plpgsql as $$
declare v_state text; v_msg text;
begin
  begin
    execute $1;
  exception when others then
    v_state := sqlstate; v_msg := sqlerrm;
  end;
  if v_state is null then raise exception 'not ok - % (no error thrown, want sqlstate %)', $4, $2; end if;
  if v_state <> $2 then raise exception 'not ok - % (threw sqlstate %, want %: %)', $4, v_state, $2, v_msg; end if;
  if $3 is not null and v_msg not like '%' || $3 || '%' then raise exception 'not ok - % (message % does not contain %)', $4, v_msg, $3; end if;
  return 'ok - ' || $4;
end $$;
create or replace function public.is_empty(text, text) returns text language plpgsql as $$
declare v_count bigint;
begin
  execute 'select count(*) from (' || $1 || ') _is_empty' into v_count;
  if v_count <> 0 then raise exception 'not ok - % (% rows, want 0)', $2, v_count; end if;
  return 'ok - ' || $2;
end $$;

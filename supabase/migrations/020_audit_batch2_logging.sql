-- ============================================================================
-- Nandha Music — 020_audit_batch2_logging.sql (full audit 30 Nov 2026,
-- batch 2, first slice: C-M11 + M2 server-side audit logging, V2)
--
-- WHAT IT FIXES (verified in code on main 23fcf79; see the audit report
-- ~/workspace/full-audit-2026-11-30.md for the evidence):
--   * C-M11 (Medium): the audit log was client-side fire-and-forget
--     only (src/lib/auditLog.js). admin_set_user() and the
--     publish-scheduled cron flip wrote NO server-side row — a direct
--     RPC call bypassed the log entirely. This migration logs inside
--     admin_set_user() itself (§1, via log_admin_action — the actor
--     comes from the caller's JWT, so the entry cannot be forged);
--     the publish-scheduled flip logs from the Edge Function (§1
--     note — the function inserts into admin_audit_log with its
--     service_role client; see supabase/functions/publish-scheduled).
--     The Users admin page's client-side log calls are REMOVED in
--     this batch (they would now double-log the same change).
--   * M2 (Medium, security scan): no security-event logging — mints
--     were already logged via 017 (audio_mint_log + burst view), but
--     rate-limit hits, publishes and deletions were invisible. §2
--     adds public.security_events (rate-limit hits from get-audio-url,
--     redis-cache and publish-scheduled); publishes log to
--     admin_audit_log via the function (above); deletions log to
--     admin_audit_log via delete-account ('user.delete', §3).
--   * V2 (Needs verification, medium confidence): tracks_review_guard
--     (013) had no search_path pin. The body was already fully
--     schema-qualified (auth.uid(), public.is_admin()), so the live
--     risk was nil — the pin (§4) is defence-in-depth, matching
--     005/007/012. (The supabase-postgres-best-practices skill would
--     pin to '' instead of 'public' — C-L17, a Low item NOT in this
--     slice; the audit explicitly asked for 'public' for consistency.)
--
-- DEPENDS ON: 012 (log_admin_action, admin_audit_log), 013
-- (tracks_review_guard), 018 (admin_set_user as redefined there —
-- §1 below is that function VERBATIM plus the C-M11 log calls).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- §1 — C-M11: admin_set_user() logs role/block changes server-side.
-- The 018 function, verbatim except the C-M11 block before
-- `return query`. Grants re-issued so the file is self-contained.
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_user(
  p_user_id uuid,
  p_role text default null,
  p_blocked boolean default null
)
returns table (
  id uuid,
  email text,
  created_at timestamptz,
  role text,
  blocked boolean,
  display_name text
)
language plpgsql
security definer
set search_path = public
as $$
-- 016 FIX (30 Nov 02:20 IST, found by the live C3 test): the RETURNS TABLE
-- output column "id" collides with profiles.id in ON CONFLICT (id) —
-- PL/pgSQL raises 42702 ambiguous column. use_column resolves every
-- ambiguous reference to the table column (the OUT variables are never
-- read by name in this body). Kept verbatim in 018.
#variable_conflict use_column
declare
  _email text;
  _created_at timestamptz;
begin
  if not public.is_admin() then
    raise exception 'not_admin' using errcode = '42501';
  end if;
  -- 018 (S1): a blocked caller may not use the admin RPCs at all —
  -- not even to unblock someone else (recovery is the SQL Editor).
  if public.is_blocked() then
    raise exception 'blocked' using errcode = '42501';
  end if;
  -- 016: an admin must not be able to demote or block themselves —
  -- there would be nobody left to undo it. Checked here, before
  -- any write, so a rejected call changes nothing.
  if p_user_id = auth.uid() then
    if p_role is not null and p_role <> 'admin' then
      raise exception 'cannot_change_own_role: an admin cannot demote their own account';
    end if;
    if p_blocked is true then
      raise exception 'cannot_block_self: an admin cannot block their own account';
    end if;
  end if;
  if p_role is not null and p_role not in ('listener', 'artist', 'admin') then
    raise exception 'invalid_role: %', p_role;
  end if;

  select u.email, u.created_at into _email, _created_at
    from auth.users u where u.id = p_user_id;
  if not found then
    raise exception 'user_not_found: %', p_user_id;
  end if;

  -- 018 (C-M2): surgical role write — add/remove ONLY what the named
  -- role implies, never a delete-all. user_roles is the authority RLS
  -- checks; profiles.role is kept in sync as the display role.
  if p_role is not null then
    if p_role = 'listener' then
      delete from public.user_roles where user_id = p_user_id;
    elsif p_role = 'artist' then
      -- Demote from admin if held; keep artist (and anything lower).
      delete from public.user_roles
        where user_id = p_user_id and role = 'admin';
      insert into public.user_roles (user_id, role)
        values (p_user_id, 'artist')
        on conflict (user_id, role) do nothing;
    else -- p_role = 'admin'
      -- Grant admin; keep every lower role (an artist stays an artist).
      insert into public.user_roles (user_id, role)
        values (p_user_id, 'admin')
        on conflict (user_id, role) do nothing;
    end if;
  end if;

  insert into public.profiles (id, email, role, blocked)
  values (p_user_id, _email, coalesce(p_role, 'listener'), coalesce(p_blocked, false))
  on conflict (id) do update set
    email = excluded.email,
    role = coalesce(p_role, public.profiles.role),
    blocked = coalesce(p_blocked, public.profiles.blocked),
    updated_at = now();

  -- 020 (C-M11): server-side audit rows for the role/block change.
  -- log_admin_action() derives the actor from the caller's JWT, so a
  -- direct RPC call cannot bypass the log the way the client-side
  -- fire-and-forget write could (the Users admin page used to log
  -- client-side AFTER the RPC — that call is removed in this batch:
  -- it would now write a duplicate row). Logged only when the
  -- parameter was supplied (an explicit admin decision), even if the
  -- value is unchanged. Fail-closed: a log failure aborts the role
  -- change — a privileged write with no audit row is worse than a
  -- rejected write (the admin can retry; the log cannot be recreated).
  if p_role is not null then
    perform public.log_admin_action(
      'user.role_change', 'user', p_user_id::text,
      jsonb_build_object('role', p_role, 'email', _email));
  end if;
  if p_blocked is not null then
    perform public.log_admin_action(
      'user.block_change', 'user', p_user_id::text,
      jsonb_build_object('blocked', p_blocked, 'email', _email));
  end if;

  return query
    select
      u.id::uuid,
      u.email::text,
      u.created_at::timestamptz,
      coalesce(
        (select 'admin' from public.user_roles r
          where r.user_id = u.id and r.role = 'admin' limit 1),
        (select 'artist' from public.user_roles r
          where r.user_id = u.id and r.role = 'artist' limit 1),
        p.role,
        'listener'
      )::text as role,
      coalesce(p.blocked, false)::boolean as blocked,
      p.display_name::text
    from auth.users u
    left join public.profiles p on p.id = u.id
    where u.id = p_user_id;
end;
$$;
-- Grants unchanged from 007/016/018 (re-issued so the file is self-contained):
-- authenticated only — never anon, never public.
revoke execute on function public.admin_set_user(uuid, text, boolean) from public;
grant execute on function public.admin_set_user(uuid, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- §2 — M2: public.security_events — the rate-limit-hit log.
-- One row per 429 from get-audio-url, redis-cache and
-- publish-scheduled (each function inserts best-effort with its
-- service_role client). No INSERT policy: only the service_role key
-- writes (it bypasses RLS); admins read, everyone else sees nothing.
-- event_type is allowlisted like 012's action list — extend it when a
-- new event type is added, never free-text.
-- ---------------------------------------------------------------------------
create table if not exists public.security_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  event_type text not null check (event_type in ('rate_limited')),
  function_name text not null,
  user_id uuid,
  ip_address text,
  details jsonb not null default '{}'::jsonb
);
alter table public.security_events enable row level security;
drop policy if exists "security_events: admin read" on public.security_events;
create policy "security_events: admin read"
  on public.security_events for select
  using (public.is_admin());
revoke all on table public.security_events from anon;
grant select on table public.security_events to authenticated;

-- ---------------------------------------------------------------------------
-- §3 — M2: admin_audit_log accepts 'user.delete' (delete-account logs
-- the self-deletion there — after the auth user is gone the row is the
-- only record the account existed). The 012 CHECK was created inline,
-- so its name is the auto-generated admin_audit_log_action_check — the
-- DO block drops it by its ACTUAL name (found via pg_constraint), so
-- this stays correct even if the name ever differs, and stays
-- idempotent on re-run (the new constraint mentions user.role_change
-- too, so a re-run drops and re-adds it).
-- ---------------------------------------------------------------------------
do $$
declare
  _con name;
begin
  select conname into _con
    from pg_constraint
    where conrelid = 'public.admin_audit_log'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%user.role_change%';
  if _con is not null then
    execute format('alter table public.admin_audit_log drop constraint %I', _con);
  end if;
end $$;
alter table public.admin_audit_log add constraint admin_audit_log_action_check check (action in (
  'track.create', 'track.update', 'track.delete', 'track.publish',
  'album.create', 'album.update', 'album.delete',
  'artist.create', 'artist.update', 'artist.delete',
  'playlist.create', 'playlist.update', 'playlist.delete',
  'lyrics.update',
  'user.role_change', 'user.block_change', 'user.delete'
));

-- ---------------------------------------------------------------------------
-- §4 — V2: pin search_path on tracks_review_guard (013).
-- ---------------------------------------------------------------------------
alter function public.tracks_review_guard() set search_path = public;

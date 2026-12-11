-- ============================================================================
-- Nandha Music — 031_search_misses.sql (10 Dec 2026)
--
-- Why: no-result searches were only saved in the browser that made them
-- (src/lib/adminStore.js recordNoResultSearch -> localStorage), so the
-- admin's Analytics page only ever showed the ADMIN'S own misses, never
-- what fans searched for. This migration adds a tiny server-side log.
--
-- Why a new table (no existing one fits without a schema change):
--   * security_events (020/024) has an event_type CHECK allowlist
--     ('rate_limited', 'scheduled_publish') and no client insert path
--     (service_role only) — it is a security log, not product analytics.
--   * recent_searches (014) is per-user, owner-only, signed-in only;
--     guests never write it and its primary key dedupes per user.
--
-- Shape: query text + timestamp ONLY. No user_id, no IP, no device — the
-- admin sees WHAT was searched, never WHO searched it.
--
-- Access:
--   * Writes: only through public.record_search_miss(p_query) — SECURITY
--     DEFINER, search_path pinned. anon + authenticated may EXECUTE it;
--     neither role holds INSERT on the table, and there is no insert
--     policy, so a direct PostgREST insert is refused.
--   * Reads: authenticated holds table SELECT (same pattern as
--     security_events in 020) but the ONLY policy is admin SELECT via
--     public.is_admin(); a non-admin signed-in user reads zero rows.
--     anon holds no privilege on the table at all.
--   * No UPDATE/DELETE for any client role.
--
-- Abuse limits inside the RPC (it is callable by anon):
--   * normalised (whitespace collapsed, trimmed, lowercased); empty or
--     longer than 100 characters is silently ignored;
--   * the same query within the last 60 seconds is ignored (dedupe —
--     a re-render or a double effect never double-counts);
--   * at most 300 rows per rolling minute across all callers (flood
--     cap) — beyond that calls are ignored, nothing errors.
--
-- Client: best-effort. src/lib/serverSearch.js recordSearchMissServer()
-- never throws; until this migration is applied the RPC 404s
-- (PGRST202) and Analytics falls back to the browser-local list and
-- says so.
--
-- Retention: none yet (rows accumulate; ~30 bytes each). A cleanup
-- job is a known gap, listed in docs/deployment-cross-check.json.
--
-- Idempotent: if not exists / create or replace / drop policy if exists.
-- NOT VERIFIED against a live database by the authoring agent; run
-- supabase/tests/031_search_misses.test.sql after applying.
-- ============================================================================

create table if not exists public.search_misses (
  id bigserial primary key,
  query text not null check (char_length(query) between 1 and 100),
  created_at timestamptz not null default now()
);

create index if not exists idx_search_misses_created
  on public.search_misses (created_at desc);

create index if not exists idx_search_misses_query_created
  on public.search_misses (query, created_at desc);

alter table public.search_misses enable row level security;

drop policy if exists "search_misses: admin read" on public.search_misses;
create policy "search_misses: admin read"
  on public.search_misses for select
  using (public.is_admin());

-- Supabase default privileges hand new tables to anon/authenticated;
-- strip them, then give back exactly table SELECT to authenticated
-- (rows still gated to admins by the policy above).
revoke all on table public.search_misses from anon, authenticated;
revoke all on sequence public.search_misses_id_seq from anon, authenticated;
grant select on table public.search_misses to authenticated;

create or replace function public.record_search_miss(p_query text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_query text := lower(btrim(regexp_replace(coalesce(p_query, ''), '\s+', ' ', 'g')));
begin
  if char_length(v_query) < 1 or char_length(v_query) > 100 then
    return;
  end if;
  if exists (
    select 1 from public.search_misses m
    where m.query = v_query
      and m.created_at > now() - interval '60 seconds'
  ) then
    return;
  end if;
  if (
    select count(*) from public.search_misses m
    where m.created_at > now() - interval '60 seconds'
  ) >= 300 then
    return;
  end if;
  insert into public.search_misses (query) values (v_query);
end;
$$;

revoke all on function public.record_search_miss(text) from public;
grant execute on function public.record_search_miss(text) to anon, authenticated;

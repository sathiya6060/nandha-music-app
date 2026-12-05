-- ============================================================================
-- Nandha Music — 021_service_role_audio_grants.sql (5 Dec 2026)
--
-- P0 regression record for the signed-in playback HTTP 500 incident.
--
-- get-audio-url uses a service_role client. Service role bypasses RLS,
-- but it still needs table-level privileges. Migration 018 added the
-- profiles.blocked lookup and migration 020 added security_events,
-- while migration 017 added audio_mint_log; none granted the table
-- privileges those writes/reads require. Every signed-in mint therefore
-- failed closed before a signed URL could be created.
--
-- These exact grants were applied to production on 5 Dec 2026 and
-- playback was user-confirmed working again. This migration codifies
-- them so a database rebuilt/restored from repo migrations keeps the
-- same playback chain. Least privilege: only the privileges used by
-- get-audio-url are granted here. The existing tracks SELECT grant is
-- migration 009; check_audio_mint_rate EXECUTE is migration 017.
-- ============================================================================

grant select on public.profiles to service_role;
grant insert on public.audio_mint_log to service_role;
grant insert on public.security_events to service_role;

-- ============================================================================
-- Nandha Music — 021_service_role_audio_grants.test.sql
-- Run AFTER migrations 001-021 in the Supabase SQL Editor.
--
-- Regression guard for the 5 Dec 2026 signed-in playback HTTP 500:
-- get-audio-url failed because service_role lacked table privileges,
-- even though service role bypasses RLS. This read-only test fails if
-- any privilege required by that chain is missing after a rebuild or
-- restore from repo migrations.
-- ============================================================================

begin;

do $$
begin
  if not has_table_privilege('service_role', 'public.profiles', 'select') then
    raise exception 'ASSERTION FAILED: service_role cannot select public.profiles';
  end if;

  if not has_table_privilege('service_role', 'public.tracks', 'select') then
    raise exception 'ASSERTION FAILED: service_role cannot select public.tracks';
  end if;

  if not has_table_privilege('service_role', 'public.audio_mint_log', 'insert') then
    raise exception 'ASSERTION FAILED: service_role cannot insert public.audio_mint_log';
  end if;

  if not has_table_privilege('service_role', 'public.security_events', 'insert') then
    raise exception 'ASSERTION FAILED: service_role cannot insert public.security_events';
  end if;

  if not has_function_privilege(
    'service_role',
    'public.check_audio_mint_rate(uuid)',
    'execute'
  ) then
    raise exception 'ASSERTION FAILED: service_role cannot execute check_audio_mint_rate(uuid)';
  end if;
end $$;

rollback;

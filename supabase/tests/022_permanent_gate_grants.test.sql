-- ============================================================================
-- Nandha Music — 022_permanent_gate_grants.test.sql
-- Run AFTER migrations 001-022 in the Supabase SQL Editor.
--
-- Permanent-gate privilege assertions for every Edge Function table
-- access plus the client slug-redirect / preview-token accesses.
-- Read-only: fails loudly if a rebuild/restore loses any grant.
-- ============================================================================

begin;

do $$
declare
  row record;
begin
  for row in
    select * from (values
      -- get-audio-url playback chain (009 + 017 + 021)
      ('service_role', 'public.profiles', 'select'),
      ('service_role', 'public.tracks', 'select'),
      ('service_role', 'public.audio_mint_log', 'insert'),
      ('service_role', 'public.security_events', 'insert'),
      -- redis-cache admin DEL check
      ('service_role', 'public.user_roles', 'select'),
      -- publish-scheduled
      ('service_role', 'public.tracks', 'update'),
      ('service_role', 'public.admin_audit_log', 'insert'),
      -- delete-account
      ('service_role', 'public.liked_tracks', 'delete'),
      ('service_role', 'public.followed_artists', 'delete'),
      ('service_role', 'public.playlists', 'delete'),
      -- client catalog / preview tokens (RLS remains the row gate)
      ('anon', 'public.slug_redirects', 'select'),
      ('authenticated', 'public.slug_redirects', 'select'),
      ('authenticated', 'public.track_preview_tokens', 'select'),
      ('authenticated', 'public.track_preview_tokens', 'insert'),
      ('authenticated', 'public.track_preview_tokens', 'update'),
      ('authenticated', 'public.track_preview_tokens', 'delete')
    ) as required(role_name, table_name, privilege)
  loop
    if not has_table_privilege(row.role_name, row.table_name, row.privilege) then
      raise exception 'ASSERTION FAILED: % cannot % %',
        row.role_name, row.privilege, row.table_name;
    end if;
  end loop;

  if not has_function_privilege(
    'service_role',
    'public.check_audio_mint_rate(uuid)',
    'execute'
  ) then
    raise exception 'ASSERTION FAILED: service_role cannot execute check_audio_mint_rate(uuid)';
  end if;
end $$;

rollback;

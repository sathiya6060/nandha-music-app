-- 039: audit log learns settings.update / settings entity
-- (Turnstile admin toggle, v1.2.38). Mirrors auditLog.js allowlists.
-- Idempotent: drop + re-add the CHECK constraints with the new values.

alter table public.admin_audit_log
  drop constraint if exists admin_audit_log_action_check;
alter table public.admin_audit_log
  add constraint admin_audit_log_action_check check (action in (
    'track.create','track.update','track.delete','track.publish',
    'album.create','album.update','album.delete',
    'artist.create','artist.update','artist.delete',
    'playlist.create','playlist.update','playlist.delete',
    'lyrics.update','user.role_change','user.block_change','user.delete',
    'settings.update'
  ));

alter table public.admin_audit_log
  drop constraint if exists admin_audit_log_entity_check;
alter table public.admin_audit_log
  add constraint admin_audit_log_entity_check check (entity in (
    'track','album','artist','playlist','lyrics','user','settings'
  ));

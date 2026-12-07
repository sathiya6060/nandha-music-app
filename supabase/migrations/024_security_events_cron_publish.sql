-- 024: allow the scheduled-publish cron to log to security_events.
-- Apply AFTER 023.
alter table public.security_events
  drop constraint if exists security_events_event_type_check;
alter table public.security_events
  add constraint security_events_event_type_check
  check (event_type in ('rate_limited', 'scheduled_publish'));

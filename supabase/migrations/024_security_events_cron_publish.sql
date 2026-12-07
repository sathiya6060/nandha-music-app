-- 024: allow the scheduled-publish cron to log to security_events.
-- Apply AFTER 023. Drops whatever CHECK currently limits event_type (its
-- auto-generated name is not relied on) and re-adds the allowlist.
do $$
declare
  c record;
begin
  for c in
    select con.conname
      from pg_constraint con
      join pg_class rel on rel.oid = con.conrelid
      join pg_namespace n on n.oid = rel.relnamespace
     where n.nspname = 'public' and rel.relname = 'security_events'
       and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ilike '%event_type%'
  loop
    execute format('alter table public.security_events drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.security_events
  add constraint security_events_event_type_check
  check (event_type in ('rate_limited', 'scheduled_publish'));

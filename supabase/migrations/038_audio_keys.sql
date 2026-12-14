-- 038: AES-128 content keys for HLS-protected audio (free tier, no new
-- service). One 16-byte key per track, stored as 32 hex chars. The key
-- table is reachable ONLY by service_role (the get-audio-url Edge
-- Function and the encode job): RLS is on with no policies and every
-- client role is revoked, so a listener can never read a key directly.
-- IDEMPOTENT. APPLY after 037.
create table if not exists public.audio_keys (
  track_id uuid primary key references public.tracks (id) on delete cascade,
  key_hex text not null check (key_hex ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default now()
);

alter table public.audio_keys enable row level security;

revoke all on public.audio_keys from public;
revoke all on public.audio_keys from anon, authenticated;
grant select, insert, update, delete on public.audio_keys to service_role;

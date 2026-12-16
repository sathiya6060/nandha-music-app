# 5. Backend Schema (ERD) — Nandha Music

Version: v1.2.28 state · 16 Dec 2026 · Source: Supabase migrations 001–038 in repo (031/032/034–038 included; verify against live DB before schema work — stale-copy risk)

## Entities (22 tables, public schema)
Core (001–011): profiles · user_roles · artists · albums · tracks · lyrics · playlists · playlist_tracks · liked_tracks · followed_artists · play_events
Added after 011 (all in repo migrations, prod-applied state UNVERIFIED for 035–038):
- `admin_audit_log` (012) — admin actions; written by log_admin_action RPC
- `slug_redirects` (013) — old_slug PK → track_id (cascade); `track_preview_tokens` (013) — token PK → track_id, expires_at
- `recent_searches` (014) — (user_id, query) PK, 100-char cap; `search_misses` (031) — no-result query text + time only, no user id, 90-day cleanup (035)
- `audio_mints` / `audio_mint_log` / `audio_mint_flags` (017) — per-user mint rate limits and log, service_role only; 037 adds distinct-track caps (40/hour, 150/24 h) inside `record_audio_mint`
- `security_events` (020/024) — rate_limited etc., service_role insert
- `site_settings` (034) — key in ('site','song_of_day'), jsonb value < 32 KB
- `audio_keys` (038) — track_id PK → tracks (cascade), key_hex (32 hex); AES-128 HLS keys, service_role ONLY (RLS on, no policies, revoked from anon/authenticated)

## ERD (Mermaid)
```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : "id"
    AUTH_USERS ||--o{ USER_ROLES : "user_id, role PK"
    AUTH_USERS ||--o{ PLAYLISTS : "owner_id"
    AUTH_USERS ||--o{ LIKED_TRACKS : "user_id"
    AUTH_USERS ||--o{ FOLLOWED_ARTISTS : "user_id"
    AUTH_USERS ||--o{ PLAY_EVENTS : "user_id (nullable)"
    ARTISTS ||--o{ ALBUMS : "artist_id"
    ARTISTS ||--o{ TRACKS : "artist_id"
    ARTISTS ||--o{ FOLLOWED_ARTISTS : "artist_id"
    ALBUMS ||--o{ TRACKS : "album_id (nullable)"
    TRACKS ||--o{ LYRICS : "track_id"
    TRACKS ||--o{ PLAYLIST_TRACKS : "track_id"
    TRACKS ||--o{ LIKED_TRACKS : "track_id"
    TRACKS ||--o{ PLAY_EVENTS : "track_id"
    PLAYLISTS ||--o{ PLAYLIST_TRACKS : "playlist_id"
    TRACKS ||--o| AUDIO_KEYS : "track_id (service_role only)"
    TRACKS ||--o{ SLUG_REDIRECTS : "track_id"
    TRACKS ||--o{ TRACK_PREVIEW_TOKENS : "track_id"
    AUTH_USERS ||--o{ RECENT_SEARCHES : "user_id"
```

## Key rules
- PKs: uuid `gen_random_uuid()`; play_events bigint identity. Join tables composite PK: playlist_tracks (playlist_id, track_id), liked_tracks (user_id, track_id), followed_artists (user_id, artist_id), user_roles (user_id, role).
- Deletes: cascade from artist/track/user; album_id and owner_id set null.
- RLS on all tables (001 + 005 hardening + 006 storage policies); roles enforced in Postgres, not UI hiding. Admin via signed-in email allowlist + admin RPCs (007/008). Service-role tracks read (009). Play-events user_id tightened (010). Previews bucket (011).
- Track rows hold URLs only, never audio bytes. Private audio bucket + public covers; signed short-lived audio URLs via `get-audio-url`.
- Lyrics: Tamil-only rule (one `ta` row).
- Seeds: DO NOT RUN any seed file — tracks already live; recreate seeds would duplicate.
- Before any Postgres change: load supabase-postgres-best-practices skill.

## Pending / unverified
Live-DB column-level diff vs migrations 001–038 NOT verified (UNVERIFIED); migrations 035–038 not confirmed applied on production; backup-restore proof pending.

## Changelog
- 16 Dec 2026 (v1.2.28 state): ERD synced to migrations 001–038 (was stale at 001–011): +11 tables, audio_keys and mint caps documented.
- 16 Dec 2026: ERD created from migrations 001–011 (first single ERD document).

---
**Maintenance rule (permanent, 16 Dec 2026): every change/deploy updates affected docs in the same work — version/date/changelog, no stale doc.**

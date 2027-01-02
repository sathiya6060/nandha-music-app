# 5. Backend Schema (ERD) — Nandha Music

Version: v1.2.74 state · 02 Jan 2027 · Source: Supabase migrations through 041 (verify against live DB before schema work)

## Entities (public schema, migrations through 041)
profiles · user_roles · artists · albums · tracks · lyrics · playlists · playlist_tracks · liked_tracks · followed_artists · play_events · admin_audit_log · slug_redirects · track_preview_tokens · recent_searches · audio_mints · audio_mint_flags · audio_mint_log · security_events · search_misses · site_settings · audio_keys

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
```

## Key rules
- PKs: uuid `gen_random_uuid()`; play_events bigint identity. Join tables composite PK: playlist_tracks (playlist_id, track_id), liked_tracks (user_id, track_id), followed_artists (user_id, artist_id), user_roles (user_id, role).
- Deletes: cascade from artist/track/user; album_id and owner_id set null.
- RLS on all tables (001 + 005 hardening + 006 storage policies); roles enforced in Postgres, not UI hiding. Admin via signed-in email allowlist + admin RPCs (007/008). Service-role tracks read (009). Play-events user_id tightened (010). Previews bucket (011).
- Owner ids are not API-readable: playlists (012) and artists (040) use column-level SELECT grants that exclude owner_id; an artist owner reads own profiles through my_artist_profiles(), which never returns owner_id. Blocked users cannot write: every RLS write policy carries is_blocked(), and the SECURITY DEFINER write RPCs log_admin_action() and record_search_miss() check it too (041). Migrations 012, 040 and 041 are not applied live yet; live state stays unverified until separate approval, application and an unauthenticated re-check.
- Track rows hold URLs only, never audio bytes. Private audio bucket + public covers; signed short-lived audio URLs via `get-audio-url`.
- Lyrics: Tamil-only rule (one `ta` row).
- Seeds: DO NOT RUN any seed file — tracks already live; recreate seeds would duplicate.
- Before any Postgres change: load supabase-postgres-best-practices skill.

## Pending / unverified
Live-DB column-level diff vs migrations through 041 not re-verified in this pack; backup-restore proof pending.

## Changelog
- 2 Jan 2027: ERD extended to migration 041 (012 playlists owner_id, 040 artists owner_id, 041 blocked-user write RPCs); not applied live, unverified.
- 20 Dec 2026 (v1.2.64): no schema or migration change; issue #155 is a frontend layout and E2E gate fix. Local visual E2E measured CLS 0.000 for signup and artist at 320/390/1280px; preview measurements remain unverified.
- 16 Dec 2026: ERD created from migrations 001–011 (first single ERD document).

---
**Maintenance rule (permanent, 16 Dec 2026): every change/deploy updates affected docs in the same work — version/date/changelog, no stale doc.**

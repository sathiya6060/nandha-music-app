# Nandha Music App — Architecture

## Stack

- **React 19 + Vite 8**, plain JavaScript (no TypeScript), React Router 7,
  TanStack React Query 5.
- **Supabase (free tier)** — Postgres + Auth + Row Level Security. Metadata
  only: artists, albums, tracks, lyrics, playlists, likes, play events.
- **Tigris private bucket `nandha-music-audio` (free tier, v1.2.0
  migration)** — full songs and pre-cut guest previews, delivered as
  short-lived signed URLs minted per play by `get-audio-url`.
  Supabase Storage remains covers plus migration fallback/rollback
  until required-mode live proof. Cloudflare R2 is not used and
  `VITE_AUDIO_BASE_URL` is unset.
- **Upstash Redis (free tier, REST)** — optional shared cache (layer 3).
- **No backend server.** The browser talks to Supabase (PostgREST/Auth/
  Storage via signed URLs) directly; all secrets are env vars
  (`VITE_*`, see `src/lib/config.js`).

Brand: Amber Gold `#F59E0B`, Charcoal Slate `#1E293B`, Warm Sand `#FEF3C7`,
Steel Grey `#64748B`, White `#FFFFFF`. Tamil text: `Noto Sans Tamil`
(fallback `system-ui`).

Version: v1.2.45 state · 18 Dec 2026

## Edge routing / Pages Functions scope (v1.2.45)

Request routing on Cloudflare Pages is split so the middleware Function is invoked only where server rendering earns its cost:

- `public/_routes.json` (26 include rules): `/`, `/sitemap.xml`, static SEO pages (`/discover`, `/epk`, `/privacy`, `/terms`, `/cookies`, `/refund` + slash forms), `/track/*`, `/album/*`, `/artist/*`, aliases (`/artist`, `/signup`, `/press`, `/about` + slash forms), `/api/csp-report`. `functions/_middleware.js` prerenders home/detail/static SEO (meta, JSON-LD, crawler body), builds the dynamic sitemap (14 URLs), 301s aliases, and 404s unknown detail slugs (noindex, 60s negative edge cache). Edge Cache API key is query-normalized; GET+HEAD; prerender `max-age=300, stale-while-revalidate=3600`.
- `public/_redirects`: known app routes (search/library/liked/playlists/profile/submit/settings/login/forgot-password/reset-password/admin, admin/*, playlist/*, mix/*) rewrite 200 to the SPA shell statically — no Function invocation. `public/_headers` carries their `X-Robots-Tag: noindex` + shell revalidate headers, plus immutable hashed-asset caching.
- `public/404.html` + `404.css`: unknown and bot-probe paths return a real static 404, no Function invocation.

Why: before v1.2.45 there was no `_routes.json`, so Pages defaulted to include /* and every static asset/probe invoked the middleware — 125,712 bot requests on 17 Dec 2026 exhausted the Workers free-tier limit. Never re-add a catch-all include; `middlewareScope.test.js` is the regression gate.

## Changelog

- 18 Dec 2026 (v1.2.45): edge routing scope section added (above); _routes/_redirects/_headers/404 split documented.

## Data flow

There are two paths, deliberately separate:

```
Metadata path (small, structured, changes often)
  UI / React Query ──► Supabase PostgREST ──► Postgres (+ RLS)
  Demo mode (no Supabase env): UI ──► src/data/catalog.js (local, 1 real track)

Audio path (large, static, bandwidth-heavy)
  Player ──► resolvePlayableUrl(track) ──► Supabase Edge Function
             `get-audio-url` ──► private Tigris signed URL
             guest preview only (30 s) / signed-in full song (60 s)
             Supabase audio is fallback only during migration
```

A track row in Postgres never contains audio bytes or signed URLs —
only `audio_128_url` / `audio_320_url` object paths. The
player therefore never waits on the database for bytes, and the
database never pays egress for audio.

## Tigris audio migration and security limit

Private objects use keys `audio/<slug>.mp3`,
`audio/submissions/<uid>/<slug>.mp3`, and
`previews/<slug>-preview.mp3`. Guests cannot request the full key:
the Edge Function derives the preview key after a published-track DB
check. Full mints preserve email-confirmation, blocked-user,
per-user rate-limit and mint-log checks. Admin/artist uploads use
exact-key, exact-size/type signed PUTs and server verification; a
direct-PUT CORS failure falls back to an authenticated Edge proxy to
the same Tigris key, not silently to Supabase once Tigris is
configured. `TIGRIS_AUDIO_MODE=fallback` is migration mode,
`=required` fails closed without Tigris, and `=off` is rollback.

Honest limit: a signed URL visible in the browser can be copied until
expiry and playable audio can be captured/recorded. Signal-style E2EE
cannot be copied blindly because the listener browser must receive
and decrypt audio to play it. The practical controls are private
objects, server authorization, least-privilege bucket-scoped keys,
very short expiry, no download affordance, private/no-store response
headers, and audit logs. Pinned offline audio remains an intentional
signed-in Cache API copy for up to 7 days and is a residual extraction
path. Preview generation on new publish remains a known broken gap.

## 5-layer caching (src/lib/cache.js)

```
Request
  1. In-memory Map (TTL: home 10 min · search 5 min · track 1 hr)
  2. localStorage, versioned key `nandha-cache-v1` (lists, 5 min)
  3. Upstash Redis via REST (shared across devices; no-op if unconfigured)
  4. React Query (`queryClientOptions` — staleTime lists 5 min,
     search 2 min, library 1 min; `cacheKeys.*` helpers)
  5. Supabase origin (or local catalog in demo mode)
```

Every layer fails gracefully: an unconfigured/missing layer is skipped,
never throws. Layer 1–2 live in the browser, layer 3 is shared,
layer 4 is the React data layer, layer 5 is the source of truth.

```
┌──────────┐   ┌──────────┐   ┌──────────┐   ┌────────────┐   ┌──────────┐
│ Memory   │──►│localStor.│──►│  Redis   │──►│React Query │──►│ Supabase │
│ Map+TTL  │   │ versioned│   │ (Upstash)│   │ staleTime  │   │ Storage  │
└──────────┘   └──────────┘   └──────────┘   └────────────┘   └──────────┘
```

## Invalidation rules

- `invalidateTrack(id)` — track detail + track lists (memory, localStorage,
  Redis, React Query).
- `invalidateHome()` — home feed only.
- `invalidateSearch()` — all cached search results.
- Album / playlist / library invalidation is handled by `invalidateCatalog()` — the
  narrow `invalidateAlbum` / `invalidatePlaylist` / `invalidateLibrary` helpers were
  removed (dead code, no callers).
- All invalidation is best-effort across layers: a Redis failure never
  blocks the UI; React Query invalidation only runs when the app has
  bound its client via `bindQueryClient()` (see `src/lib/cache.js`).
- Rule of thumb: **mutate → invalidate the narrowest key** (one track,
  one album), never wipe the whole cache on a single edit.

## Play counts

`recordPlay(trackId)` only increments an in-memory counter. `flushPlays()`
writes the buffered counts to Supabase `play_events` **every 5 minutes**
or on `visibilitychange` / `beforeunload` — never on every play, so a
listening session costs one batched write instead of hundreds.

## Rate limiting

Client-side token bucket in `src/lib/cache.js`: **100 requests/minute
per action** (`rateLimit(action)`). It protects the free tiers from
accidental loops (e.g. a runaway search box); it is not a security
boundary — real enforcement is RLS on the server.

## Security headers (S7, 27 Nov 2026)

`public/_headers` (served by Cloudflare Pages) sets CSP, HSTS,
`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`,
`Referrer-Policy` and `Permissions-Policy` on every route. CSP notes:

- `script-src 'unsafe-inline'` is REQUIRED: `index.html` carries the
  inline boot-guard script (shows a Reload button instead of a silent
  blank page when React fails to mount). The script is first-party,
  static, and touches no user data.
- `style-src 'unsafe-inline'` is REQUIRED: the app sets inline
  `style={{}}` attributes throughout (React inline styles).
- `fonts.googleapis.com` / `fonts.gstatic.com`: Noto Sans Tamil +
  Inter (Google Fonts stays as-is — self-hosting is out of scope).
- `*.supabase.co`: Supabase PostgREST/Auth/covers/fallback + the
  `get-audio-url` Edge Function.
- Exact `nandha-music-audio.t3.tigrisfiles.io`: private Tigris signed
  audio GET/PUT only; no wildcard storage host.
- `*.upstash.io`: Upstash Redis REST (guarded reads via redisGuard.js).
- `media-src` allows `blob:`, Supabase fallback, and the exact
  private Tigris bucket host.

## Demo mode

When `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` are missing,
`isDemoMode` is true: `supabase` is `null`, the UI reads
`src/data/catalog.js` (1 real track only — the 199 sample tracks were
deleted 26 Nov 2026, real data only),
audio plays from `/public/assets`, play counts stay local, and Redis
calls are skipped. Everything renders and plays without any account.

## Files

| File | Responsibility |
|---|---|
| `src/lib/config.js` | Env config, demo-mode flag, `audioUrl(track, quality)` |
| `src/lib/supabase.js` | Supabase client (null in demo mode) |
| `src/lib/cache.js` | 5-layer cache, invalidation, play buffering, rate limit |
| `src/data/catalog.js` | Local catalog: 1 real track only, search, lookups |
| `supabase/migrations/001_schema.sql` | Postgres DDL + RLS |
| `docs/architecture.md` | This document |
| `docs/spec.md` | Product spec (PRD) |

- 18 Dec 2026 (v1.2.46): routes 25 rules (overlap fix) + deploy-stop preview gates (PageSpeed/SEO/Search Console/all-API/click-to-play/E2E full-cover). Version: v1.2.46 state · 18 Dec 2026.

## Quality gate architecture (v1.2.47, 18 Dec 2026)
Layer rules enforced by scripts/check-architecture.mjs: functions/ and src/ isolated, src/lib below src/components below src/pages, scripts standalone. API contract in docs/openapi.yaml with breaking-change baseline diff. Coverage floor ratchet + seeded shuffle test + zero-warning lint + type-check in pre-deploy-check.sh. Security automation PR/push/weekly; release automation tag-to-release. Gate fail = deploy stop.

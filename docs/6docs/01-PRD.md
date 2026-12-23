# 1. PRD — Nandha Music App

Version: v1.2.70 state · 23 Dec 2026

## Objective
Spotify-style streaming web app/PWA for Nandha Music — Tamil devotional, love and melody songs. Free to listen, fast on mobile, manageable by the label without a developer. Site: https://nandhamusic.pages.dev

## Users & roles
| Role | Can |
|---|---|
| Guest | Browse, search, 5-second preview per song; gate sheet → sign-in for full song |
| Listener (signed in) | Full songs, likes, own playlists, library, queue, repeat/shuffle |
| Artist | Listener powers + edit own tracks/albums/lyrics (RLS-enforced) |
| Admin | All content, roles, curated playlists, release status (draft/scheduled/published); admin only via signed-in email allowlist |

## Scope (live, v1.2.28)
- Home feed, search (Tamil + English), albums/artists/playlists, full player (play/pause/next/prev/card toggle verified guest), queue, liked songs, Daily Mix.
- Guest 5-sec gate + signed audio; signed-in full playback.
- Tamil-only lyrics (one `ta` row, 40 lines — English lyrics removed by rule).
- Aarti alarm in-shell, no /aarti route (time validation live; song selection optional by design — required-or-not decision PENDING).
- Admin panel: tracks/albums/artists/playlists/lyrics, release scheduling.
- Catalog: real songs only, no demo/sample data (199 placeholders deleted 26 Nov 2026). 60-song catalog plan blocked on Sathiya's song files.

## Success criteria
- Click-to-play under 1.5s every deploy (v1.2.28 guest measured 538–945ms — permanent gate).
- Zero app console errors/warnings; zero Sonar open issues.
- Free tier only, always; no paid service/card route. Edge Functions are invoked only for SEO/detail/sitemap routes (v1.2.45 _routes.json scope) so bot/probe traffic cannot exhaust the Workers free-tier limit (125,712 bot requests on 17 Dec 2026).
- Admin publishes a song end-to-end without code changes.

## Out of scope / on hold
- No new features for now (7 Dec 2026): existing app issue-free, bug-free, secure; target 8.5/10. Not production-ready — do not claim.
- PR #72 new UI ON HOLD — do not merge/deploy.
- Subscriptions/payments, ads, offline downloads beyond current pin behaviour, podcasts, comments, merch.
- No promise of 100% download blocking.

## Pending / unverified
- Signed-in HLS/direct-segment proof after v1.2.28; HLS_ENFORCE stays OFF (enabling breaks offline pin via 409 use_hls; needs segment proof + pin decision).
- Guest 401 console source, card aria-label Play/Pause gap.
- Phone notification/deep-link, fresh APK proof, confirmation-mail proof, backup-restore proof, scheduled-publish proof.

## Changelog
- 20 Dec 2026 (v1.2.64, issue #155): reserve signup/Turnstile and artist loading geometry; cover-gate diagnostics report layout-shift sources and boxes at 320/390/1280px, with the 0.05 CLS limit unchanged. Local mock measurements were 0.000 for signup and artist at all widths, with no layout-shift entries or console/network/page violations (Turnstile site key absent). Preview verification remains pending because its hostname does not resolve from this environment.
- 18 Dec 2026 (v1.2.45): Pages Functions invocation scoped to SEO/detail/sitemap/alias/api routes via public/_routes.json; static assets, known app routes and unknown/probe paths no longer invoke the middleware, protecting the free-tier Workers limit. No user-facing flow change.
- 16 Dec 2026: pack created from docs/spec.md (v1, outdated) updated to v1.2.28 state.

---
**Maintenance rule (permanent, 16 Dec 2026): every change/deploy updates affected docs in the same work — version/date/changelog, no stale doc.**

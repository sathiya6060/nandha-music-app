# 3. App Flow — Nandha Music App

Version: v1.2.68 state · 22 Dec 2026

## Guest journey
Home → song tap → 5-sec preview plays → gate sheet → sign-in → full song unlocks. Guest click-to-play measured 538–945ms (v1.2.28).

## Signed-in journey
Home → Search / Library / Playlists → song tap → full play → Now Playing → queue, next/prev, repeat/shuffle, like, add to playlist. Persistent player across pages. Daily Mix available.

## Screen map
Home · Discover · Search · Library · Playlists · Album · Artist · Now Playing · Liked · EPK · Profile · Settings · Admin (allowlist only). Aarti alarm is in-shell only — no /aarti route (404 by design). Mobile-first 390px; responsive 320/390/1280. If Tamil lettering harms alignment, UI text English-only with clean alignment.

## Player flow
Tap card → signed URL minted via `get-audio-url` Edge Function → audio streams direct (Tigris/Supabase Storage) → pause/next/prev/card-toggle. Signed-URL 403 → auto-refresh once per track load, resume from stop point. HLS path encoded; enforce OFF (see TRD).

## Admin flow
Sign in (allowlisted email) → add/edit track, album, artist, playlist, lyrics → status draft → scheduled → published → appears on home when published. APIC strip on audio upload.

## Error / edge flows
- Slow/blocked load: app must self-recover (old service-worker cache lesson) — no user cache-clear workaround.
- Redis down: home falls back to Postgres; UI never blocked.
- Console must stay zero errors/warnings; fixed issues gated in CI so they cannot return.
- Unknown/probe URL (v1.2.45): static branded 404 page with real 404 status and home link, served without invoking a Pages Function. Unknown song/album/artist slug: middleware 404 shell (noindex). Known app routes (search/library/login/admin/playlist/mix etc.) load the SPA shell statically via _redirects — play/pause/next/prev/playlist/share/search/nav/cards/login/admin flows unchanged.

## Pending / unverified
Signed-in HLS track-change proof (v1.2.27 had ~5–8s change, stalls, queue/card faults); alarm song-required decision; visible back-to-top decision.

## Changelog
- 19 Dec 2026 (v1.2.63, issue #155): while Home's lazy chunk loads, its route fallback reserves the Home loading-panel height so `footer.app-footer` does not jump from the viewport below the fold. Settled Home/playback/navigation flows are unchanged; regression: delayed-chunk CLS E2E.
- 20 Dec 2026 (v1.2.64, issue #155): signup and artist loading states reserve their final geometry; auth/session and catalog flows are unchanged. No auth, artist actions, or listener flows are bypassed. The cover gate logs source boxes at 320/390/1280px and enforces CLS <=0.05. Local mock E2E: CLS 0.000, no shift entries, and zero console/network/page violations across both routes; preview is still unverified.
- 19 Dec 2026 (v1.2.51): Home cards play inside their section list so Next/Previous work; E2E cover gate covers play/pause/next/prev, search-as-you-type, nav, detail pages.
- 18 Dec 2026 (v1.2.45): edge routing scope fix — app routes static via _redirects, unknown paths static 404.html, middleware only for SEO/detail/sitemap/alias/api routes. No journey change.
- 16 Dec 2026: pack created from App Flow page (27 Nov 2026) + v1.2.28 verified behaviour.

---
**Maintenance rule (permanent, 16 Dec 2026): every change/deploy updates affected docs in the same work — version/date/changelog, no stale doc.**


## Turnstile toggle flow (v1.2.38)
Admin -> Site Settings -> Security check (Turnstile) checkbox -> Save. Auth forms read the setting (loading/error = ON, safe default). OFF shows the Supabase Attack Protection warning in admin; owner turns that off in the Supabase dashboard for a full disable.

## UI/UX v1.2.44 (17 Dec 2026)
- Typing in TopBar while on `/search` updates results live without Enter; junk query shows No results empty state.
- Consent banner reserve present from first paint; no footer shift on mount.
- Update banner is in-flow (position: relative) so it never covers the sticky TopBar/searchbox.
- First-tab /search: lazy Search chunk failure reloads once (sessionStorage guard) instead of crashing to the error boundary.



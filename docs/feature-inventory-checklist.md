# Nandha Music — Feature Inventory Checklist (permanent)

Rule (Sathiya, 6 Dec 2026): inventory everything in current code into
this checklist; cross-verify every deployment so nothing is missed;
proceed only when checklist coverage is 100%. Whenever a new feature
is added, add it to this checklist and verify it in the same PR.
Coverage 100% means every code item is listed/mapped — it does NOT
mean every item PASSes. PASS needs named evidence in the core /
enterprise checklists.

Permanent gate: `src/lib/__tests__/featureInventoryContract.test.js`
fails CI if any route, page, admin screen, lib service, player
module, Edge Function, workflow or migration exists in code but is
not listed here. Removing a feature must remove its row here.

Deployment cross-check: `docs/deployment-cross-check.json` is the
machine-readable journey manifest (returning phone, CSS applied,
guest, signed-in, admin, console, version/build, headers,
rollback/version record, known core gaps, synthetic declined).
`scripts/check-deployment-cross-check.mjs` runs in pre-deploy/CI
and blocks on a missing/stale row, inventory drift, a verified row
without evidence/regression test, or synthetic becoming required.
Broken/unverified rows are known gaps, never PASS.

Gapless E2E coverage (6 Dec 2026): the manifest enumerates every
inventory item, route, lazy chunk, journey check
(guest/signed-in/admin × mobile/desktop × console/network/returning
SW cache) and all 64 core rows with status/evidence/known gap.
Pre-deploy/CI mechanically compares those sets with this inventory
and `src/App.jsx`; any unmapped or stale item blocks. Every built
`dist/assets/*.css` is dispatched through the service worker after
build. Coverage is not PASS.

Tigris private-audio journey (added 7 Dec 2026, unverified): existing
full/preview objects sync to private `nandha-music-audio`; guest signs
preview only, signed-in signs full song, Admin/artist upload writes
exact Tigris keys, Supabase fallback/rollback stays until required-mode
live proof. Evidence/status: deployment manifest row
`tigris-private-audio` (not PASS by listing).

Version: v1.2.47 state · 18 Dec 2026

## Edge routing files (added v1.2.45, 18 Dec 2026)

- [ ] `public/_routes.json` — Pages Functions invocation scope: 26 SEO/detail/sitemap/alias/api rules only, no catch-all (gate: middlewareScope.test.js)
- [ ] `public/_redirects` — known app routes rewrite 200 to SPA shell statically, no Function invocation
- [ ] `public/_headers` — security/CSP, immutable assets, app-route noindex + shell revalidate, 404 cache
- [ ] `public/404.html` — static branded 404 for unknown/probe paths, real 404 status, noindex
- [ ] `public/404.css` — external 404 stylesheet (strict CSP, no inline style)
- [ ] `functions/_middleware.js` — SEO prerender/meta/JSON-LD, dynamic sitemap, alias 301s, unknown-slug 404, normalized edge cache key + HEAD + SWR + 60s negative cache
- [ ] `middlewareScope.test.js` — regression gate for invocation scope, redirects, headers, 404 and edge cache

## Changelog

- 18 Dec 2026 (v1.2.45): edge routing files declared above; middleware scope fix after 125,712 bot requests on 17 Dec 2026 exhausted Workers free-tier limit.

## Returning-user / deployment journeys (added 6 Dec 2026 incident)
- [ ] Returning phone with stale/corrupt service-worker cache boots or self-recovers once (bootRecoveryContract.test.js)
- [ ] Corrupt cached JavaScript is rejected and refetched (bootRecoveryContract.test.js)
- [ ] Stalled asset/navigation fetch times out instead of hanging (bootRecoveryContract.test.js)
- [ ] Active tab detects new deployment (5-min + visibility SW update check) and reloads exactly once, loop-guarded (pwa.test.js deployment update gate)
- [ ] Deployment reload preserves login, queue and track position on next play (pwa.test.js + PlayerContext pending resume)
- [ ] Version banner fallback when SW update cannot apply (App.jsx useVersionCheck)
- [ ] Boot guard fallback shown only after one failed recovery, never a reload loop (bootRecoveryContract.test.js)

## Routes (src/App.jsx) (37)
Every route must be exercised guest + signed-in + admin where applicable.
- [ ] `*` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/admin` — mapped; evidence status in core/enterprise checklist (not PASS by listing)

Duplicate-code gate: `scripts/check-duplicate-code.mjs` runs in CI (workflow-hardening `duplicate-code` job on PRs), fails on duplicated blocks of >=10 normalized lines in changed files (shared-helper rule: extract one shared helper, no exclusion weakening) and enforces the SonarCloud duplication-on-new-code limit of 3% for the PR head.


## CodeQL advanced setup (added 31 Dec 2026)

- [x] `codeql.yml` — advanced CodeQL workflow (`.github/workflows/codeql.yml`) reporting required `Analyze (actions)`, `Analyze (javascript-typescript)`, and `Analyze (python)` contexts on every PR to main/master with no path filters; replaces CodeQL default setup, which skipped dependency-only PRs.
- [ ] `/album/:id` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/artist/:id` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/cookies` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/discover` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/epk` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/forgot-password` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/library` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/liked` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/login` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/mix/:id` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/playlist/:id` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/playlists` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/privacy` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/profile` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/refund` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/reset-password` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/search` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/settings` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/submit` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/terms` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `/signup` — alias redirect (v1.2.10); verify live, not PASS by listing
- [ ] `/press` — alias redirect (v1.2.10); verify live, not PASS by listing
- [ ] `/artist` — alias redirect (v1.2.10); verify live, not PASS by listing
- [ ] `/about` — alias redirect (v1.2.10); verify live, not PASS by listing
- [ ] `/track/:id` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `albums` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `analytics` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `artists` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `audit-log` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `lyrics` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `playlists` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `review` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `royalties` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `settings` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `tracks` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `tracks/:id/edit` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `tracks/new` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `users` — mapped; evidence status in core/enterprise checklist (not PASS by listing)

## Pages (src/pages) (24)
Page-level journey, empty/error/loading states.
- [ ] `Album.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `Artist.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `Discover.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `EPK.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `ForgotPassword.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `Home.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `Library.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `Liked.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `Login.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `MixPage.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `NotFound.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `PlaylistDetail.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `Playlists.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `Profile.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `ResetPassword.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `Search.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `Settings.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `SubmitTrack.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `Track.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `legal/Cookies.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `legal/LegalPage.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `legal/Privacy.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `legal/Refund.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `legal/Terms.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)

## Admin screens (src/admin) (15)
Allowlist-only; atomic writes; audit log.
- [ ] `AdminLayout.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `AlbumsAdmin.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `Analytics.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `ArtistsAdmin.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `AuditLog.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `Dashboard.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `FallbackBanner.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `LyricsAdmin.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `PlaylistsAdmin.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `ReviewQueue.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `RoyaltiesAdmin.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `SiteSettings.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `TrackEditor.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `TracksAdmin.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `UsersAdmin.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)

## Lib services (src/lib) (56)
Unit/contract test or explicit NOT TESTED row in enterprise checklist.
- [ ] `alertRules.js` — anti-loop alert thresholds (dead-man heartbeat, Redis fallback=degraded, play p95); external firing UNVERIFIED
- [ ] `AuthProvider.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `ToastProvider.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `adminGate.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `adminStore.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `analytics.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `auditLog.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `auth.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `authHelpers.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `backupStorage.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `cache.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `config.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `consent.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `cookieInventory.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `coverUrl.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `dataExport.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `deleteAccount.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `errors.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `guestGate.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `hiddenTracks.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `i18n.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `libraryData.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `libraryOwner.js` — on-device library owner marker; sign-out/account switch clears shared likes, follows, playlists and recents so the next user inherits nothing (2 Jan 2027); regression: signOutLibraryLeak.test.js
- [ ] `localData.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `mixes.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `monitoring.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `offline.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `pageMeta.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `posthog.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `posthogSdk.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `playSync.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `playlistOrder.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `previewToken.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `pwa.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `recentSearches.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `redisGuard.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `releaseScheduling.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `royalties.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `scheduledPublish.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `searchMatch.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `serverSearch.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `share.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `shareCard.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `hlsPlayback.js` — lazy hls.js AES-128 playback for protected tracks, falls back to signed MP3; needs live proof after encode job
- [ ] `signedAudio.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `sleepTimer.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `streak.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `supabase.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `supabaseAdmin.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `supabaseCatalog.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `toast.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `toastId.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `toastOptions.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `trackUtils.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `turnstile.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `userLibrary.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `userPlaylists.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `validateStored.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)

## Player modules (src/player) (19)
Guest gate, queue, signed audio, resume.
- [ ] `LyricsPanel.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `MobilePlayer.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `PlayerBar.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `PlayerContext.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `PreviewBanner.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `QueuePanel.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `SleepTimerSheet.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `StoryCard.jsx` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `playerConstants.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `playerContext.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `playerHelpers.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `playerUtils.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `queueUtils.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `useAudioEngine.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `useGuestPreview.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `useMediaSession.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `usePlayer.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `usePlayerQueue.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `useSleepTimer.js` — mapped; evidence status in core/enterprise checklist (not PASS by listing)

## Edge Functions (supabase/functions) (4)
Identity, role, input, rate limit, error handling.
- [ ] `delete-account` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `get-audio-url` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `publish-scheduled` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `redis-cache` — mapped; evidence status in core/enterprise checklist (not PASS by listing)

## Workflows (.github/workflows) (2)
CI, Lighthouse, Sonar. Scheduled signed-in synthetic re-added 16 Dec 2026 (v1.2.30, owner risk-ok); unverified until listener secrets set + first green run, never a PR gate.
- [ ] `ci.yml` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `deploy.yml` — manual approval-gated deploy + smoke test + auto-rollback; unverified
- [ ] `monitor.yml` — 15-minute uptime + signup-settings monitor; unverified
- [ ] `encode-hls.yml` — manual job encoding tracks to AES-128 HLS in Tigris; needs 4 secrets; not run against real Tigris; unverified
- [ ] `publish-scheduled.yml` — 5-minute cron calling publish-scheduled with x-cron-secret; needs secrets; unverified
- [ ] `synthetic.yml` — 6-hourly signed-in playback synthetic (live site, listener secrets); unverified, not required, not PASS
- [ ]   `workflow-hardening.yml` - actionlint+zizmor, weekly Scorecard; unverified
- [ ] `mutation.yml` — weekly Stryker mutation gate scoped to 10 files guestGate/adminGate/redisGuard/signedAudio/coverUrl/queueUtils/playerUtils/playerHelpers/playlistOrder/userPlaylists (stryker.config.mjs, thresholds.break 85, expanded score 86.25% 22 Dec 2026); manual dispatch too; not a PR gate (run ~13 min); unverified until first green scheduled/manual run
- [ ] `security-scan.yml` — free security scan (ZAP/Nuclei/Katana/ffuf/SQLmap-detection/Dalfox/Trivy/Semgrep/Gitleaks) + k6 light load + axe/bundle-size/broken-links, own site only, PR/push/weekly/manual; unverified until first green run

## Migrations (supabase/migrations) (22)
Ordered, applied live, grant/policy contract.
- [ ] `001_schema.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `002_gapfix_columns.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `003_user_library.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `004_play_counts_trigger.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `005_rls_hardening.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `006_storage_policies.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `007_admin_users_rpc.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `008_admin_analytics_reads.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `009_service_role_tracks_read.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `010_tighten_play_events_user_id.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `011_previews_bucket.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `012_audit_log.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `013_release_scheduling.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `014_search_fts.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `015_fix_plays_trigger.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `016_fix_admin_self_protection.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `017_audio_mint_limits.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `018_audit_batch1_artist_surface.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `019_fix_anon_is_blocked_grant.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `020_audit_batch2_logging.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `021_service_role_audio_grants.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `022_permanent_gate_grants.sql` — mapped; evidence status in core/enterprise checklist (not PASS by listing)
- [ ] `024_security_events_cron_publish.sql` — allows scheduled_publish security event; unverified
- [ ] `025_mint_success_only_dedupe.sql` — successful-only mint counting + same-track 60s dedupe; unverified until applied
- [ ] `027_review_fixes.sql` — playlists cascade, mint lock + flag, artist edit requeue, submitter guard, preview TTL cap, covers MIME; unverified until applied
- [ ] `028_review_columns_authenticated.sql` — track_review_info() admin/owner RPC (no authenticated column revoke yet), slug-redirect no-overwrite, service_role SELECT artists/albums/lyrics for redis-cache verify; unverified until applied
- [ ] `029_revoke_review_columns_authenticated.sql` — authenticated column-level SELECT on tracks (review_note/submitted_by/reviewed_* hidden from non-owners), tracks_review_info() batch admin/owner RPC; unverified until applied
- [ ] `030_slug_hijack_guard.sql` — non-admins cannot take another track's old (redirect) slug; unverified until applied
- [ ] `032_release_date_ist.sql` — record_play compares release_date with the IST date (was UTC); unverified until applied
- [ ] `035_search_release_gate_and_misses_retention.sql` — server search IST release gate + search_misses 90-day cleanup; unverified until applied
- [ ] `036_marakka_release_date.sql` — fills Marakka Mudiyuma release_date 2026-06-19 (Spotify for Artists source) for SEO datePublished; unverified until applied
- [ ] `038_audio_keys.sql` — service_role-only AES-128 content keys for HLS tracks; unverified until applied
- [ ] `039_audit_settings_action.sql` — audit log settings.update action for Site Settings changes (Turnstile toggle v1.2.38); unverified until applied
- [ ] `039_tamil_lyrics.test.sql` - B10 Tamil lyrics roundtrip + uniqueness; unverified until SQL CI green
- [ ] `042_authenticated_track_write_grants.sql` - restore authenticated track insert/update + select(submitted_by) removed by 026; RLS/triggers still guard; unverified until SQL CI green
- [ ] `037_audio_mint_distinct_caps.sql` — anti-scraping: 40 distinct tracks/hour and 150/24 h mint caps; unverified until applied
- [ ] `034_site_settings.sql` — global site settings + Song of the Day (public read, admin write, audit via log_admin_action); unverified until applied
- [ ] `026_hide_internal_track_columns.sql` — anon column-level SELECT on tracks (hides review_note/submitted_by/reviewed_*); unverified until applied
- [ ] `023_p0_catalog_hygiene_and_server_plays.sql` — TEST-track publish guard + record_play/record_plays RPC (direct play_events INSERT revoked); needs SQL test run on staging
- [ ] `012_hide_playlist_owner_id.sql` — column-level SELECT on playlists excluding owner_id; unverified until applied live and re-checked unauthenticated
- [ ] `040_hide_artist_owner_id.sql` — column-level SELECT on artists excluding owner_id, owner-update WITH CHECK, my_artist_profiles() RPC; unverified until applied live and re-checked unauthenticated
- [ ] `041_blocked_write_rpcs.sql` — blocked-user check on log_admin_action() and record_search_miss(), write-policy verification; SQL test supabase/tests/041_blocked_write_rpcs.test.sql; unverified until applied live
- [ ] `031_search_misses.sql` — server-side no-result search log (query text + time only, no user id); anon/authenticated write only via SECURITY DEFINER record_search_miss() (60 s same-query dedupe, 300/min flood cap), admin-only read for Analytics; SQL test supabase/tests/031_search_misses.test.sql; unverified until applied

## Coverage count

Inventoried code items: 179 (routes 37, pages 24, admin 15, lib 55, player 19, edge functions 4, workflows 2, migrations 23), plus 7 returning-user/deployment journey rows. Coverage is enforced by the contract test above.

## Test-mapping gaps (gapless audit, 6 Dec 2026)
Before this audit: 175 code items had no inventory row and the
returning stale-SW journey had no test. After: 0 inventory gaps
(CI contract gate). Items below have no direct test-file mention;
they are covered only indirectly (PlayerContext/App/admin suites)
or NOT TESTED — listed here and in enterprise-audit-todo.md, not PASS:
- lib: `libraryData.js`, `ToastProvider.jsx`
- player: `useSleepTimer.js`, `usePlayerQueue.js`, `useMediaSession.js`, `useGuestPreview.js`, `useAudioEngine.js`, `playerContext.js`, `playerConstants.js`, `SleepTimerSheet.jsx`, `QueuePanel.jsx`, `PreviewBanner.jsx`, `MobilePlayer.jsx`, `LyricsPanel.jsx`
- pages: `SubmitTrack.jsx`, `ResetPassword.jsx`, `Profile.jsx`, `NotFound.jsx`, `MixPage.jsx`, `ForgotPassword.jsx`
- admin: `UsersAdmin.jsx`, `SiteSettings.jsx`, `RoyaltiesAdmin.jsx`, `ReviewQueue.jsx`, `LyricsAdmin.jsx`, `FallbackBanner.jsx`

## Adopted release practices (company-grade, free tier)
- Traceability: code inventory <-> checklist <-> regression test <-> live proof; new feature updates all four in one PR (CI gate above).
- Returning-user journey: stale/corrupt SW cache, deployment update reload-once, login/queue/position preservation are permanent tests.
- Preview proof: local e2e-server with real _headers + 390/1280 screenshots before deploy; CI Playwright no-skip + Lighthouse + Sonar.
- Identity: semantic version + unique buildId + commit SHA + changelog + git tag per deploy.
- Monitoring: Sentry, PostHog, Better Stack/status, Redis guard; synthetic signed-in playback workflow added 16 Dec 2026 v1.2.30 (not required, not PASS until secrets + first green run).
- Rollback readiness: previous Pages deployment + git tag retained; rollback = redeploy previous build, verify version.json. Restore/rollback drill still NOT TESTED (gap).
Remaining company-grade gaps: staging environment with production-like data, admin MFA, backup-restore drill, signed-in/admin live E2E proof for broken core rows. Synthetic monitor declined by owner. Listed in enterprise-audit-todo.md; app is not claimed production-ready until core rows pass.

## Protection-gate inventory extension (71)

Declare-gate now covers components, e2e specs, scripts, locales and Pages Functions — new file declare pannama CI fail.

- [ ] `AartiAlarmWatcher.jsx`
- [ ] `AddToPlaylistPicker.jsx`
- [ ] `ConsentBanner.jsx`
- [ ] `DetailStates.jsx`
- [ ] `EmptyState.jsx`
- [ ] `ErrorBoundary.jsx`
- [ ] `Footer.jsx`
- [ ] `HideButton.jsx`
- [ ] `Icons.jsx`
- [ ] `LanguageSwitcher.jsx`
- [ ] `Logo.jsx`
- [ ] `OfflineStorage.jsx`
- [ ] `PageEmptyState.jsx`
- [ ] `PinButton.jsx`
- [ ] `Section.jsx`
- [ ] `Sidebar.jsx`
- [ ] `Spinner.jsx`
- [ ] `TopBar.jsx`
- [ ] `TrackCard.jsx`
- [ ] `TrackRow.jsx`
- [ ] `TurnstileWidget.jsx`
- [ ] `a11y.spec.js`
- [ ] `admin.spec.js`
- [ ] `auth-hardening.spec.js`
- [ ] `delete-account.spec.js`
- [ ] `full-cover.spec.js`
- [ ] `guest.spec.js`
- [ ] `listener.spec.js`
- [ ] `monitoring.spec.js`
- [ ] `no-demo-data.spec.js`
- [ ] `offline.spec.js`
- [ ] `permanent-gate.spec.js`
- [ ] `mobile-390-ux.spec.js`
- [ ] `gaps-gate.spec.js`
- [ ] `playlists.spec.js`
- [ ] `privacy.spec.js`
- [ ] `redis-cache-auth.spec.js`
- [ ] `release-scheduling.spec.js`
- [ ] `search-server.spec.js`
- [ ] `security.spec.js`
- [ ] `signed-playback.spec.js`
- [ ] `visual.spec.js`
- [ ] `backup-storage.mjs`
- [ ] `check-auth-settings.mjs`
- [ ] `check-build-env.mjs`
- [ ] `check-built-css-sw.mjs`
- [ ] `check-bundle-size.js`
- [ ] `check-deployment-cross-check.mjs`
- [ ] `check-e2e-no-skips.mjs`
- [ ] `check-pr-rules.mjs`
- [ ] `check-production-config.mjs`
- [ ] `deploy-pages.sh`
- [ ] `e2e-server.mjs`
- [ ] `e2e-visual-baselines.mjs`
- [ ] `e2e-visual-baselines.test.js`
- [ ] `encode-hls.mjs`
- [ ] `generate-icons.mjs`
- [ ] `generate-cover-variants.mjs` — writes shipped 400px WebP card variants to public/assets/covers at prebuild/predev (21 Dec 2026 PageSpeed image delivery)
- [ ] `coverVariantsData.mjs` — base64 400px WebP variants for pre-v2 live covers, total 89.6 KB (21 Dec 2026)
- [ ] `generate-sitemap.mjs`
- [ ] `live-playback-check.mjs`
- [ ] `pre-deploy-check.sh`
- [ ] `releaseProvenance.mjs`
- [ ] `restore-drill.sh`
- [ ] `run-sql-tests.sh`
- [ ] `smoke-test.mjs`
- [ ] `write-version.mjs`
- [ ] `en.js`
- [ ] `hi.js`
- [ ] `ta.js`
- [ ] `_middleware.js`
- [ ] `_sitemap.js`
- [ ] `csp-report.js`
- [ ] `protection-gates.spec.js`
- [ ] `live-cover.spec.js`
- [ ] `prdGatesContract.test.js`
- [ ] `freeTierContract.test.js`
- [ ] `protectionGatesContract.test.js`
- [ ] `smokePropagationContract.test.js`
- [ ] `tsconfig.json` (strict checkJS allowlist, v1.2.43)
- [ ] `typecheckContract.test.js`
## Gate files (added v1.2.46, 18 Dec 2026) (9)

Version: v1.2.47 state · 18 Dec 2026

- [ ] `lighthouserc.pagespeed.cjs` — PageSpeed deploy-stop gate (Perf>=80, CLS<=0.05, LCP<=5.5s ratchet, FCP<=1.8s, TBT<=200ms, unused JS/cache/image budgets, SEO/A11y/BP=100)
- [ ] `seo-gate.mjs` — SEO + Search Console pre-submit gate (sitemap 14, schema, canonical, robots, noindex, 404, internal links)
- [ ] `wait-preview-assets.mjs` - preview propagation wait gate (version SHA + assets 200)
- [ ] `api-status-gate.mjs` — all-API read+write status gate
- [ ] `pagespeedGate.test.js` — gate contract + routes-overlap regression
- [ ] `syntheticWorkflowContract.test.js` — synthetic.yml must pass every env var its specs require (22 Dec 2026)
- [ ] `e2e/full-cover.spec.js` — strengthened full-cover E2E (routes, clicks, search, cards, share, next/prev, timing, console zero)

## Changelog

- 18 Dec 2026 (v1.2.46): gate files declared above; deploy-stop preview gates.
- [ ] `check-architecture.mjs` — architecture layer-violation lint gate (v1.2.47)
- [ ] `check-full-scope-review.mjs` — permanent full-scope review gate: every PR body must attest migrations, edge functions, lib, admin, pages, workflows and gap-register were checked.
- [ ] `check-id-security-gate.mjs` — permanent ID security gate: owner_id grants, client owner_id filters, blocked-user write gate and Redis write authorisation must stay fixed (2 Jan 2027, PR #251)
- [ ] `check-api-contract.mjs` — OpenAPI lint + breaking-change diff gate (v1.2.47)
- [ ] `check-coverage-floor.mjs` — coverage floor ratchet gate (v1.2.47)
- [ ] `check-duplicate-code.mjs` — duplicate-code gate: fails on 10-line duplicated blocks in PR-changed files or Sonar duplication over 3% (2 Jan 2027, PR #252)
- [ ] `release.yml` — tag-to-release automation with version/changelog gate (v1.2.47)

| clsReserves.test.js | CLS source reserves regression (deploy #34) |


| docs/6docs/09-E2E-Report.md | E2E file-wise line-wise report |
| src/lib/__tests__/coverGateLayoutContract.test.js | Async CLS cover gate contract (deploy #40) |
`workflow-hardening.yml` — actionlint + zizmor on workflow PRs, weekly OpenSSF Scorecard SARIF; not a required check yet, unverified until 

- `validate-sbom.mjs` (`scripts/validate-sbom.mjs`): SBOM validator for Security Scan SBOM job (23 Dec 2026, PR #208).


- [x] `scripts/gate-advisor.cjs` - Gate Advisor (Danger JS + reviewdog), PR #213, v1.2.69; regression: scripts/gate-advisor.test.js
- [x] `danger-osv.test.js` - danger OSV regression: danger >=14 pinned, no parse-git-config in lockfile (v1.2.71)

- [x] `dangerfile.cjs` - Gate Advisor (Danger JS + reviewdog), PR #213, v1.2.69; regression: scripts/gate-advisor.test.js

- [x] `.github/workflows/gate-advisor.yml` - Gate Advisor (Danger JS + reviewdog), PR #213, v1.2.69; regression: scripts/gate-advisor.test.js

- [x] `gate-advisor.test.js` - Gate Advisor (Danger JS + reviewdog), PR #213, v1.2.69
- [x] `gate-advisor-64.contract.test.js` - Gate Advisor 64/64 exact gates, PR #225, v1.2.71; regression: scripts/gate-advisor-64.contract.test.js

- [x] `gate-advisor.yml` - Gate Advisor (Danger JS + reviewdog), PR #213, v1.2.69

- [x] `gate-advisor.cjs` - Gate Advisor (Danger JS + reviewdog), PR #213, v1.2.69

## Missing-gates gate (added 23 Dec 2026)
- Workflow: `missing-gates.yml` — docs links + gate inventory on PR/push.
- Scripts: `check-missing-gates.mjs`, `check-missing-gates.test.js`.




## ADLC + RankCLI SEO + Lighthouse gate (added 26 Dec 2026)
- [x] `rankcli-seo.yml` — RankCLI SEO scan workflow (score>=80 gate, production URL)
- [x] `rankcliGate.test.js` — RankCLI workflow contract
- [x] `lighthouseGate.test.js` — Lighthouse CI gate contract (existing lhci autorun + thresholds)
- [x] `adlcContract.test.js` — ADLC stage files contract
- [x] `docs/adlc/README.md` — ADLC index
- [x] `00-intent.md` — ADLC Intent stage
- [x] `01-spec.md` — ADLC Spec stage
- [x] `02-build.md` — ADLC Build stage
- [x] `03-test.md` — ADLC Test stage
- [x] `04-gate.md` — ADLC Gate stage
- [x] `05-monitor.md` — ADLC Monitor stage

- [x] `e2eInventoryGate.test.js` — E2E inventory never-miss gate (all 23 specs mapped, no skip/fixme)
- [x] `admin.spec.js` — admin E2E spec mapped in inventory



- [x] `visualGate.test.js` — visual regression CI-Linux baseline + mask dynamic gate
- [x] `update-visual-baselines.yml` — manual CI Linux visual baseline generation workflow
- [x] `visual-regression.md` — visual regression docs, CI Linux rule, official free limits




# E2E detailed report - file-wise, line-wise (19 Dec 2026, v1.2.63)

Generated from code on branch fix/v1.2.62-cls-final. Status = gate wiring in code;
run status is proven only by CI/deploy logs, not by this file.

## e2e/a11y.spec.js - 169 lines, 3 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/a11y.spec.js:63 | axe: ${route.slug} has zero serious/critical violations |
| e2e/a11y.spec.js:78 | axe: home with the mini player bar open has zero serious/critical violations |
| e2e/a11y.spec.js:162 | axe: admin redirect target has zero serious/critical violations |

## e2e/admin.spec.js - 244 lines, 7 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/admin.spec.js:117 | admin signs in and lands on the dashboard |
| e2e/admin.spec.js:124 | admin creates a track draft, edits it, and deletes it |
| e2e/admin.spec.js:155 | admin publishes a track with audio, then unpublishes and deletes it |
| e2e/admin.spec.js:188 | admin creates and deletes an album |
| e2e/admin.spec.js:201 | admin creates and deletes an artist |
| e2e/admin.spec.js:213 | admin creates and deletes a curated playlist |
| e2e/admin.spec.js:225 | admin changes a listener role to artist and reverts it |

## e2e/auth-hardening.spec.js - 101 lines, 9 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/auth-hardening.spec.js:15 | /login links to the forgot-password page |
| e2e/auth-hardening.spec.js:24 | /forgot-password renders the reset form and sends nothing without an email |
| e2e/auth-hardening.spec.js:35 | /forgot-password with an email shows the neutral sent copy (backend) or the config error (CI) |
| e2e/auth-hardening.spec.js:47 | /reset-password with no link shows the invalid-link state |
| e2e/auth-hardening.spec.js:55 | /reset-password with an expired-link hash shows the invalid-link state at once |
| e2e/auth-hardening.spec.js:63 | no Turnstile widget renders when no site key is configured |
| e2e/auth-hardening.spec.js:72 | no session-expiry banner on a plain signed-out load |
| e2e/auth-hardening.spec.js:79 | provoked auth failure |
| e2e/auth-hardening.spec.js:88 | /login sign-in with wrong credentials shows the distinct invalid-credentials error (backend only) |

## e2e/delete-account.spec.js - 68 lines, 5 tests

- gate.js import: YES
- registered in: playwright.synthetic.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/delete-account.spec.js:20 | delete-account anonymous calls are rejected |
| e2e/delete-account.spec.js:30 | no Authorization header returns 401 unauthorized |
| e2e/delete-account.spec.js:39 | anon key as Bearer token returns 401 unauthorized |
| e2e/delete-account.spec.js:52 | garbage Bearer token returns 401 unauthorized |
| e2e/delete-account.spec.js:64 | GET returns 405 method_not_allowed |

## e2e/full-cover.spec.js - 171 lines, 6 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/full-cover.spec.js:34 | guest every route + home buttons ${vp.name} |
| e2e/full-cover.spec.js:58 | signed-in listener routes ${vp.name} |
| e2e/full-cover.spec.js:68 | signed-in admin every section ${vp.name} |
| e2e/full-cover.spec.js:83 | gate clicks nav search cards share next/prev ${vp.name} |
| e2e/full-cover.spec.js:125 | detail routes real slug + unknown 404 shell |
| e2e/full-cover.spec.js:134 | Home lazy fallback keeps the footer below the fold without layout shift |

## e2e/gaps-gate.spec.js - 42 lines, 5 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/gaps-gate.spec.js:3 | gaps gate |
| e2e/gaps-gate.spec.js:4 | deploy proof: version.json has version and buildId |
| e2e/gaps-gate.spec.js:11 | logo bare-N check: header uses bare N, no lockup |
| e2e/gaps-gate.spec.js:19 | console 0/0 on home |
| e2e/gaps-gate.spec.js:30 | LCP budget under 4000ms on home |

## e2e/guest.spec.js - 162 lines, 11 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/guest.spec.js:13 | home loads with the real track |
| e2e/guest.spec.js:37 | home shows an honest error state when the backend is down |
| e2e/guest.spec.js:46 | track page shows an honest error with retry when the backend is down |
| e2e/guest.spec.js:55 | search finds the track |
| e2e/guest.spec.js:65 | track page renders |
| e2e/guest.spec.js:73 | clicking a track title opens the track page (no false not-found) |
| e2e/guest.spec.js:87 | library, liked and discover pages load |
| e2e/guest.spec.js:97 | admin redirects to login when signed out |
| e2e/guest.spec.js:105 | deep admin routes redirect to login when signed out (URL changes, no admin chrome) |
| e2e/guest.spec.js:122 | clicking a track opens the mini player |
| e2e/guest.spec.js:132 | guest play uses only a signed private preview and never a full-song mint |

## e2e/listener.spec.js - 222 lines, 11 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/listener.spec.js:48 | sign up creates an account and signs in — or asks for email confirmation |
| e2e/listener.spec.js:71 | listener signs in with the test account |
| e2e/listener.spec.js:77 | listener can like a track and see it in Liked Songs |
| e2e/listener.spec.js:105 | listener can create a playlist and see it on /playlists |
| e2e/listener.spec.js:125 | listener can sign out from the account menu |
| e2e/listener.spec.js:136 | playlist CRUD (signed-in) |
| e2e/listener.spec.js:137 | add-to-playlist picker offers  |
| e2e/listener.spec.js:151 | rename a user playlist |
| e2e/listener.spec.js:166 | delete a user playlist |
| e2e/listener.spec.js:179 | remove a track from a user playlist |
| e2e/listener.spec.js:194 | reorder tracks in a user playlist |

## e2e/live-cover.spec.js - 256 lines, 4 tests

- gate.js import: NO - MISS
- registered in: playwright.config.js, playwright.cover.config.js
- status: MISS

| Line | Test |
|---|---|
| e2e/live-cover.spec.js:140 | cover route ${route} @ ${vp.name} |
| e2e/live-cover.spec.js:163 | cover unknown route is a real 404 @ ${vp.name} |
| e2e/live-cover.spec.js:173 | cover detail routes discovered from Home @ ${vp.name} |
| e2e/live-cover.spec.js:200 | cover player controls + search + nav @ ${vp.name} |

## e2e/mobile-390-ux.spec.js - 35 lines, 2 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/mobile-390-ux.spec.js:4 | mobile 390 UX gate |
| e2e/mobile-390-ux.spec.js:14 | bottom nav fits, tap targets and text not clipped |

## e2e/monitoring.spec.js - 38 lines, 2 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/monitoring.spec.js:14 | monitoring smoke |
| e2e/monitoring.spec.js:15 | app boots and monitoring state matches the build |

## e2e/no-demo-data.spec.js - 189 lines, 6 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/no-demo-data.spec.js:63 | no demo/fallback wording on any main page |
| e2e/no-demo-data.spec.js:74 | no track content while the catalog loads |
| e2e/no-demo-data.spec.js:110 | DB unreachable shows an honest error, never the fallback track |
| e2e/no-demo-data.spec.js:133 | hung DB shows an error within a bounded time, never endless skeletons |
| e2e/no-demo-data.spec.js:151 | hung DB on a track page shows an honest error, never endless skeletons |
| e2e/no-demo-data.spec.js:162 | every main page shows real content within a bounded time |

## e2e/offline.spec.js - 293 lines, 3 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/offline.spec.js:165 | pinned track plays while offline (signed-in) |
| e2e/offline.spec.js:205 | expired pin shows Download again instead of playing |
| e2e/offline.spec.js:223 | queued plays flush on reconnect |

## e2e/permanent-gate.spec.js - 102 lines, 4 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/permanent-gate.spec.js:15 | core guest routes render with zero console/network errors |
| e2e/permanent-gate.spec.js:50 | version.json carries commit provenance tied to the Sentry release |
| e2e/permanent-gate.spec.js:66 | home layout boxes fit 390px and 1280px without clipping the shell |
| e2e/permanent-gate.spec.js:84 | settings shows the human app version without horizontal overflow |

## e2e/playlists.spec.js - 380 lines, 12 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/playlists.spec.js:51 | create playlist from /playlists, toast, and persists across reload |
| e2e/playlists.spec.js:66 | empty state appears only in Your Playlists, never in the curated section |
| e2e/playlists.spec.js:77 | rename a user playlist on its detail page |
| e2e/playlists.spec.js:91 | delete asks for confirmation — cancel keeps it, confirm deletes it |
| e2e/playlists.spec.js:111 | add a track via the TrackRow overflow menu picker |
| e2e/playlists.spec.js:133 | add a track via a brand-new playlist from the picker |
| e2e/playlists.spec.js:154 | add a track from the Track page button |
| e2e/playlists.spec.js:167 | remove a track and reorder on a user playlist detail page |
| e2e/playlists.spec.js:193 | mobile detail rows |
| e2e/playlists.spec.js:196 | detail row title stays readable at 390px |
| e2e/playlists.spec.js:215 | signed-in sync (mocked session) |
| e2e/playlists.spec.js:227 | signed-in sync path (mocked session): adding a track fires the remote write |

## e2e/privacy.spec.js - 115 lines, 8 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/privacy.spec.js:15 | privacy + cookies pages |
| e2e/privacy.spec.js:16 | /privacy lists every processor and the in-app rights |
| e2e/privacy.spec.js:36 | /cookies lists the audited keys and no HTTP cookies of our own |
| e2e/privacy.spec.js:59 | consent record lifecycle |
| e2e/privacy.spec.js:60 | accept records timestamp+version, banner stays away, Settings can reopen it |
| e2e/privacy.spec.js:85 | decline records declined and the app still works |
| e2e/privacy.spec.js:97 | Settings data export |
| e2e/privacy.spec.js:98 | guest export downloads the full JSON shape |

## e2e/protection-gates.spec.js - 62 lines, 4 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/protection-gates.spec.js:16 | search shows result while typing, no Enter |
| e2e/protection-gates.spec.js:41 | mobile home CLS < 0.05 |
| e2e/protection-gates.spec.js:46 | mobile press CLS < 0.05 |
| e2e/protection-gates.spec.js:51 | every rendered img has alt on guest routes |

## e2e/redis-cache-auth.spec.js - 75 lines, 3 tests

- gate.js import: YES
- registered in: playwright.synthetic.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/redis-cache-auth.spec.js:36 | redis-cache anonymous writes are rejected |
| e2e/redis-cache-auth.spec.js:46 | anonymous SET returns 401 |
| e2e/redis-cache-auth.spec.js:61 | anonymous DEL returns 401 |

## e2e/release-scheduling.spec.js - 42 lines, 5 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/release-scheduling.spec.js:15 | /submit asks a guest to sign in |
| e2e/release-scheduling.spec.js:24 | /admin/review redirects a guest to /login |
| e2e/release-scheduling.spec.js:29 | /admin/royalties redirects a guest to /login |
| e2e/release-scheduling.spec.js:34 | track page has a copy-link button |
| e2e/release-scheduling.spec.js:39 | expired preview link shows the expired state, not the track |

## e2e/search-server.spec.js - 50 lines, 4 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/search-server.spec.js:22 | Tamil query finds the track |
| e2e/search-server.spec.js:26 | Latin transliterated query finds the Tamil track |
| e2e/search-server.spec.js:30 | no-results query shows suggestions, not a dead end |
| e2e/search-server.spec.js:42 | guest recent searches persist in localStorage |

## e2e/security.spec.js - 184 lines, 10 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/security.spec.js:41 | security: XSS payloads in search never execute |
| e2e/security.spec.js:51 | security: XSS payload in playlist name renders as inert text |
| e2e/security.spec.js:65 | security: XSS payload in track title from the DB renders as inert text |
| e2e/security.spec.js:86 | security: CSP and security headers are served |
| e2e/security.spec.js:104 | security: open-redirect and javascript: URLs are rejected |
| e2e/security.spec.js:115 | security: guest cannot reach admin routes |
| e2e/security.spec.js:123 | provoked anon rejection |
| e2e/security.spec.js:132 | security: anonymous full mint and Redis write are rejected; preview is preview-only (contract) |
| e2e/security.spec.js:162 | security: no service_role or Tigris secret/permanent audio URL in the served bundle |
| e2e/security.spec.js:178 | security: no cookies are set by the app |

## e2e/signed-playback.spec.js - 108 lines, 1 tests

- gate.js import: YES
- registered in: playwright.synthetic.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/signed-playback.spec.js:16 | signed-in listener mints and plays past the guest gate |

## e2e/visual.spec.js - 152 lines, 2 tests

- gate.js import: YES
- registered in: playwright.config.js
- status: GATE

| Line | Test |
|---|---|
| e2e/visual.spec.js:85 | visual: ${route.slug} @ ${width}px |
| e2e/visual.spec.js:136 | visual: admin @ 1440px (signed-in only) |

## Gate scripts

| File | Lines | Wired in |
|---|---|---|
| scripts/api-status-gate.mjs | 61 | workflow, package.json |
| scripts/backup-storage.mjs | 115 | test/helper only |
| scripts/check-api-contract.mjs | 44 | package.json |
| scripts/check-architecture.mjs | 45 | package.json |
| scripts/check-auth-settings.mjs | 88 | workflow |
| scripts/check-build-env.mjs | 15 | test/helper only |
| scripts/check-built-css-sw.mjs | 70 | test/helper only |
| scripts/check-bundle-size.js | 120 | package.json |
| scripts/check-coverage-floor.mjs | 20 | package.json |
| scripts/check-deployment-cross-check.mjs | 226 | test/helper only |
| scripts/check-e2e-no-skips.mjs | 45 | package.json |
| scripts/check-pr-rules.mjs | 53 | workflow |
| scripts/check-production-config.mjs | 76 | workflow |
| scripts/deploy-pages.sh | 10 | test/helper only |
| scripts/e2e-server.mjs | 167 | test/helper only |
| scripts/e2e-visual-baselines.mjs | 15 | test/helper only |
| scripts/encode-hls.mjs | 114 | workflow |
| scripts/generate-icons.mjs | 246 | package.json |
| scripts/generate-sitemap.mjs | 37 | package.json |
| scripts/lib/apiGateMint.mjs | 6 | test/helper only |
| scripts/lib/apiGateMint.test.js | 12 | test/helper only |
| scripts/lib/encodeHlsHelpers.mjs | 23 | test/helper only |
| scripts/lib/encodeHlsHelpers.test.js | 33 | test/helper only |
| scripts/lib/hlsEncode.mjs | 78 | test/helper only |
| scripts/lib/previewAssets.mjs | 20 | test/helper only |
| scripts/lib/previewAssets.test.js | 20 | test/helper only |
| scripts/lib/seoGate.mjs | 15 | test/helper only |
| scripts/lib/seoGate.test.js | 25 | test/helper only |
| scripts/live-playback-check.mjs | 109 | workflow |
| scripts/pre-deploy-check.sh | 46 | workflow, package.json |
| scripts/releaseProvenance.mjs | 81 | test/helper only |
| scripts/restore-drill.sh | 44 | test/helper only |
| scripts/run-sql-tests.sh | 31 | workflow |
| scripts/seo-gate.mjs | 78 | workflow, package.json |
| scripts/smoke-test.mjs | 164 | workflow |
| scripts/wait-preview-assets.mjs | 43 | workflow |
| scripts/write-version.mjs | 48 | package.json |

## Unit contract tests

| File | Lines | Tests |
|---|---|---|
| src/admin/__tests__/adminList.test.js | 365 | 6 |
| src/admin/__tests__/adminListPages.test.js | 315 | 5 |
| src/admin/__tests__/adminTrackOrder.test.js | 135 | 2 |
| src/admin/__tests__/searchMisses.test.js | 140 | 9 |
| src/admin/__tests__/statusStrip.test.js | 169 | 4 |
| src/admin/__tests__/trackEditor.test.js | 439 | 6 |
| src/admin/lib/__tests__/adminHealth.test.js | 166 | 16 |
| src/admin/lib/__tests__/listUtils.test.js | 121 | 13 |
| src/admin/lib/__tests__/trackEditorForm.test.js | 153 | 12 |
| src/admin/lib/analytics.test.js | 192 | 18 |
| src/admin/lib/trackEditorSteps.test.js | 191 | 23 |
| src/components/__tests__/aartiAlarmWatcher.test.js | 128 | 3 |
| src/components/__tests__/addToPlaylistPicker.test.js | 327 | 15 |
| src/components/__tests__/consentBanner.test.js | 210 | 8 |
| src/components/__tests__/errorBoundary.test.js | 92 | 9 |
| src/components/__tests__/mobileUiDefects.test.js | 227 | 23 |
| src/components/__tests__/offlineStorage.test.js | 150 | 3 |
| src/components/__tests__/pinButton.test.js | 106 | 2 |
| src/components/__tests__/topBar.test.js | 142 | 2 |
| src/components/__tests__/trackRow.test.js | 193 | 4 |
| src/lib/__tests__/adminErrors.test.js | 40 | 4 |
| src/lib/__tests__/adminGate.test.js | 43 | 4 |
| src/lib/__tests__/adminHealth.test.js | 114 | 12 |
| src/lib/__tests__/adminNav.test.js | 112 | 10 |
| src/lib/__tests__/analytics.test.js | 242 | 18 |
| src/lib/__tests__/artistSubmit.test.js | 357 | 15 |
| src/lib/__tests__/auditLog.test.js | 124 | 7 |
| src/lib/__tests__/auth.test.js | 206 | 26 |
| src/lib/__tests__/authHardening.test.js | 151 | 17 |
| src/lib/__tests__/authRecovery.test.js | 252 | 5 |
| src/lib/__tests__/backupStorage.test.js | 217 | 17 |
| src/lib/__tests__/bootRecoveryContract.test.js | 263 | 13 |
| src/lib/__tests__/cache.test.js | 562 | 27 |
| src/lib/__tests__/catalog.test.js | 63 | 6 |
| src/lib/__tests__/clsReserves.test.js | 6 | 2 |
| src/lib/__tests__/config.test.js | 39 | 5 |
| src/lib/__tests__/consent.test.js | 94 | 9 |
| src/lib/__tests__/consoleIssuesContract.test.js | 30 | 4 |
| src/lib/__tests__/cookieInventory.test.js | 101 | 7 |
| src/lib/__tests__/coverGateContract.test.js | 64 | 7 |
| src/lib/__tests__/coverSizing.test.js | 35 | 1 |
| src/lib/__tests__/coverUrl.test.js | 45 | 8 |
| src/lib/__tests__/dataExport.test.js | 236 | 9 |
| src/lib/__tests__/deleteAccount.test.js | 126 | 11 |
| src/lib/__tests__/deleteAccountBudget.test.js | 27 | 3 |
| src/lib/__tests__/deploymentCrossCheckContract.test.js | 75 | 7 |
| src/lib/__tests__/devtoolsIssuesContract.test.js | 63 | 7 |
| src/lib/__tests__/enforcementContract.test.js | 23 | 2 |
| src/lib/__tests__/errors.test.js | 79 | 6 |
| src/lib/__tests__/featureInventoryContract.test.js | 87 | 5 |
| src/lib/__tests__/fetchTrack.test.js | 146 | 4 |
| src/lib/__tests__/freeTierContract.test.js | 15 | 2 |
| src/lib/__tests__/grantPolicyContract.test.js | 386 | 13 |
| src/lib/__tests__/guestGate.test.js | 88 | 11 |
| src/lib/__tests__/hlsEncode.test.js | 47 | 2 |
| src/lib/__tests__/hlsPlayback.test.js | 91 | 9 |
| src/lib/__tests__/i18n.test.js | 74 | 8 |
| src/lib/__tests__/localData.test.js | 72 | 2 |
| src/lib/__tests__/middlewareScope.test.js | 161 | 18 |
| src/lib/__tests__/migration012.test.js | 135 | 11 |
| src/lib/__tests__/migration021.test.js | 49 | 3 |
| src/lib/__tests__/mixes.test.js | 129 | 12 |
| src/lib/__tests__/monitoring.test.js | 332 | 22 |
| src/lib/__tests__/offline.test.js | 115 | 15 |
| src/lib/__tests__/pageMeta.test.js | 131 | 13 |
| src/lib/__tests__/pagespeedGate.test.js | 64 | 4 |
| src/lib/__tests__/permanentGateContract.test.js | 104 | 8 |
| src/lib/__tests__/playSync.test.js | 259 | 18 |
| src/lib/__tests__/playerPlayTarget.test.js | 55 | 5 |
| src/lib/__tests__/playlistOrder.test.js | 84 | 12 |
| src/lib/__tests__/posthog.test.js | 188 | 10 |
| src/lib/__tests__/prRulesGate.test.js | 98 | 11 |
| src/lib/__tests__/prdGatesContract.test.js | 56 | 10 |
| src/lib/__tests__/previewClip.test.js | 199 | 17 |
| src/lib/__tests__/previewToken.test.js | 111 | 5 |
| src/lib/__tests__/productionConfigCheck.test.js | 60 | 7 |
| src/lib/__tests__/protectionGatesContract.test.js | 96 | 9 |
| src/lib/__tests__/pwa.test.js | 403 | 22 |
| src/lib/__tests__/redisGuard.test.js | 393 | 19 |
| src/lib/__tests__/releaseProvenance.test.js | 78 | 5 |
| src/lib/__tests__/releaseScheduling.test.js | 162 | 18 |
| src/lib/__tests__/repoRules.test.js | 8 | 1 |
| src/lib/__tests__/royalties.test.js | 165 | 16 |
| src/lib/__tests__/scheduledPublish.test.js | 33 | 1 |
| src/lib/__tests__/searchMatch.test.js | 134 | 20 |
| src/lib/__tests__/securityHeaders.test.js | 233 | 16 |
| src/lib/__tests__/securityScanWorkflowContract.test.js | 74 | 5 |
| src/lib/__tests__/securitySourceScan.test.js | 122 | 20 |
| src/lib/__tests__/seoFiles.test.js | 146 | 10 |
| src/lib/__tests__/seoPrerender.test.js | 195 | 15 |
| src/lib/__tests__/seoSmallGaps.test.js | 102 | 7 |
| src/lib/__tests__/seoSpeed.test.js | 22 | 4 |
| src/lib/__tests__/serverSearch.test.js | 151 | 16 |
| src/lib/__tests__/signedAudio.test.js | 364 | 31 |
| src/lib/__tests__/siteSettings.test.js | 314 | 19 |
| src/lib/__tests__/slugRedirect.test.js | 117 | 4 |
| src/lib/__tests__/smokePropagationContract.test.js | 41 | 5 |
| src/lib/__tests__/sonarP1Contract.test.js | 54 | 5 |
| src/lib/__tests__/songSecurityContract.test.js | 37 | 6 |
| src/lib/__tests__/stopPlayback.test.js | 32 | 2 |
| src/lib/__tests__/streak.test.js | 161 | 19 |
| src/lib/__tests__/supabaseAdmin.test.js | 1194 | 55 |
| src/lib/__tests__/supabaseCatalog.test.js | 179 | 17 |
| src/lib/__tests__/supabaseFetchTimeout.test.js | 111 | 6 |
| src/lib/__tests__/swShell.test.js | 66 | 3 |
| src/lib/__tests__/tapTargets.test.js | 20 | 2 |
| src/lib/__tests__/tasteAndSleep.test.js | 84 | 4 |
| src/lib/__tests__/tigrisAudioContract.test.js | 200 | 10 |
| src/lib/__tests__/toast.test.js | 81 | 9 |
| src/lib/__tests__/turnstileToggle.test.js | 16 | 2 |
| src/lib/__tests__/typecheckContract.test.js | 49 | 3 |
| src/lib/__tests__/userLibrary.test.js | 442 | 16 |
| src/lib/__tests__/userPlaylists.test.js | 259 | 27 |
| src/lib/__tests__/v1211Batch.test.js | 76 | 8 |
| src/lib/__tests__/validateStored.test.js | 89 | 10 |
| src/lib/__tests__/versionHistoryContract.test.js | 63 | 4 |
| src/lib/catalog/__tests__/catalogDedupe.test.js | 195 | 4 |
| src/lib/catalog/__tests__/releaseGate.test.js | 198 | 11 |
| src/lib/catalog/__tests__/reviewInfoRpc.test.js | 131 | 5 |
| src/lib/catalog/__tests__/sharedCachePrivacy.test.js | 35 | 2 |
| src/pages/__tests__/discoverHook.test.js | 186 | 3 |
| src/pages/__tests__/gapFix1226.test.js | 18 | 3 |
| src/pages/__tests__/homeCls.test.js | 44 | 4 |
| src/pages/__tests__/homePolish.test.js | 17 | 2 |
| src/pages/__tests__/likedPage.test.js | 126 | 2 |
| src/pages/__tests__/playlistDetail.test.js | 375 | 8 |
| src/pages/__tests__/searchPage.test.js | 186 | 3 |
| src/pages/__tests__/siteSettingsWiring.test.js | 29 | 3 |
| src/pages/__tests__/trackPage.test.js | 232 | 6 |
| src/pages/legal/__tests__/legalPages.test.js | 155 | 4 |
| src/player/__tests__/lyricsPanel.test.js | 129 | 6 |
| src/player/__tests__/playerDoubleTap.test.js | 196 | 4 |
| src/player/__tests__/playerGuestPreview.test.js | 59 | 1 |
| src/player/__tests__/playerHlsE2e.test.js | 162 | 7 |
| src/player/__tests__/playerLoading.test.js | 192 | 5 |
| src/player/__tests__/playerPauseBuffering.test.js | 17 | 3 |
| src/player/__tests__/playerPinOffline.test.js | 159 | 5 |
| src/player/__tests__/playerPlay.test.js | 150 | 4 |
| src/player/__tests__/playerPrefetch.test.js | 78 | 1 |
| src/player/__tests__/playerReviewFixes.test.js | 139 | 7 |
| src/player/__tests__/queueUtils.test.js | 91 | 12 |
| src/player/__tests__/sleepTimerProvider.test.js | 30 | 1 |
| scripts/lib/apiGateMint.test.js | 12 | 2 |
| scripts/lib/encodeHlsHelpers.test.js | 33 | 4 |
| scripts/lib/previewAssets.test.js | 20 | 3 |
| scripts/lib/seoGate.test.js | 25 | 4 |

Total E2E test declarations: 126

## CLS Reserve Follow-up (PR #151, 20 Dec 2026)
- Locked .topbar__actions and .topbar__auth to 44px (lex-wrap: nowrap), main to 100dvh, and .discover-card__body / .discover-card__actions / .detail-head min-heights after profiling Deploy #35 (50532011661) shifts on /signup, /artist, and /mix.

## CLS Margin-Collapse & Captcha Slot Fix (PR #152, 20 Dec 2026)
- Added display: flow-root on main to prevent child top-margin collapse from shifting <main> (81px -> 73px) when Discover replaces LoadingFallback.
- Added .auth-captcha-slot (min-height: 112px) around Turnstile + notice in Login.jsx to prevent submit-button CLS on /login and /signup.

## LoadingFallback 60vh & Topbar Specificity Fix (PR #153, 20 Dec 2026)
- Changed LoadingFallback minHeight from 100dvh to 60vh so <main> stays 100dvh (844px) instead of expanding to 1052px (100dvh + padding-bottom) and shrinking back to 844px on route mount.
- Raised specificity to .topbar .topbar__actions (lex-wrap: nowrap; height: 44px) and .auth-captcha-slot to 132px.

## Final CLS Anti-Collapse & 186px Captcha Slot (PR #154, 20 Dec 2026)
- Added padding-top: 1px; margin-top: -1px; on .main to prevent child top-margin collapse from shifting <main> ( .2338 CLS on /artist) while preserving exact visual snapshot heights.
- Raised .auth-captcha-slot to 186px so /signup submit button stays fixed when Turnstile + notice resolve.

## Footer Gate + Richer Cover Diagnostics (v1.2.66, 20 Dec 2026)
- Deploy #41 (272377f) preview cover gate: signup mobile 0.126, artist 0.288/0.098, signup 320px 0.197; live not deployed (deploy-stop worked). Shift sources: footer entering viewport 0.2338 (artist) / 0.03 (signup), signup button +73/-126px, topbar first shift 0.0157.
- Fix: footer invisible (box kept) until initial data loads finish (the lazy skeleton already keeps it below the fold); unused .settings-seg CSS removed to stay inside the CSS budget. Cover report now lists shift time, DOM path and a `chrome` block. UNVERIFIED on live; the mock backend does not reproduce signup button / topbar shifts.

## Deploy #45–#47 Root-Cause Fixes & Live Verification (20 Dec 2026)
- `functions/_middleware.js` (`handleRequest`): Alias 301 redirects (`/signup`, `/artist`, `/press`, `/about`) now use `${url.origin}${alias}` instead of hardcoded `${SITE}` (which bounced preview gates to stale live `v1.2.44`) or undefined `reqUrl.origin` (which caused HTTP 500 in Deploy #46).
- `src/pages/MixPage.jsx`: Moved `<span className="sr-only" role="status">` after `.list-stack` in the loading branch so `.page-head` (child 0) and `.list-stack` (child 1) keep stable DOM indices across `loading -> loaded` (eliminates `0.1307` CLS).
- `src/lib/__tests__/clsReserves.test.js`: Added runtime `onRequest` test verifying `/signup` and `/artist` return `301` on the request's own origin (`16/16` passing with `coverGateLayoutContract.test.js`).
- **PR #161 & PR #163**: All 10/10 CI checks passed (`lint + tests + build + e2e`, `lighthouse (mobile, Slow 4G)`, `SonarCloud`, `CodeQL`, `Analyze`, `pr rules`, `sql migrations + RLS tests`, `edge function deno tests`) and squash-merged to `main` (`9cd5864d5ca3c7196524276afeea9c851e9122ac`).
- **Deploy #47 (`run 50635307519`)**: Completed with `success` across all 17 active steps — `E2E cover gate on preview (deploy-stop)`: **50 passed (2.8m)**; `E2E cover gate on live site`: **50 passed (2.6m)**; live `https://nandhamusic.pages.dev/version.json` verified at `1.2.68` (`buildId: mxvx97kj-3dc37597`, `commitSha: 9cd5864d5ca3c7196524276afeea9c851e9122ac`).
- `src/styles/theme.css`: Added `scroll-padding-top: var(--topbar-h, 60px)` on `html` so scrolled/focused controls (e.g., `.discover-card__action` at 320px) never slide behind the sticky topbar.

## UI/UX Overlap & Alignment Audit + PR #165 (20 Dec 2026)
- **Audited:** 25 routes across `1440×900`, `1280×800`, `390×844`, `320×568` on live `https://nandhamusic.pages.dev` (`0` horizontal overflow, `0` out-of-bounds, `0` clipped text, `0` broken images, `0` undersized mobile touch targets).
- **Bug 1 (Fixed in PR #165):** Scrolled `320×568` `/discover` buttons overlapped sticky topbar — fixed via `scroll-padding-top: var(--topbar-h, 60px)` on `html` in `src/styles/theme.css` + `clsReserves.test.js` assertion.
- **Bugs 2–4 (Preserved / Non-bugs):** `Sign in` hidden at `<=360px` (intentional `101px` CLS reserve), `61px` mobile topbar (`@media (max-width:700px)` CLS reserve), `404` console error (intentional `/nonexistent-404-page` route only; `/` has `0` 404s).
- **Deploy (`run 50645875250`, live `b1cd89fe8983c9422e92dbc97a43ad35d39b5161`):** `E2E cover gate on preview`: **50 passed (2.8m)**; `E2E cover gate on live site`: **50 passed (2.8m)**; `version.json`: `1.2.68` (`mxw0rmkc-ac6f0c6d`).
- **Pending / Unverified:** Authenticated `/admin/*` & signed-in listener UI/UX audit, scheduled `Synthetic (signed-in playback)` failure on `main`, and Encrypted HLS (`038_audio_keys`) live proof.
## Live Synthetic Env Wiring (22 Dec 2026)
- `Synthetic (signed-in playback)` run 50936041861 (and earlier scheduled runs) failed at the first assertion: `VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are required for the live synthetic`. The workflow did not pass them. Fixed in `synthetic.yml`; `syntheticWorkflowContract.test.js` fails without it.
- Status: signed-in live playback / delete-account / Redis HIT = UNVERIFIED until the owner adds `E2E_LISTENER_EMAIL` and `E2E_LISTENER_PASSWORD` secrets and one run is green.
- Enterprise upgrade (22 Dec 2026): post-deploy signed-in synthetic in `deploy.yml` (rollback on failure; missing secrets = UNVERIFIED warning, not a pass), synthetic schedule every 30 min, GitHub issue alert on failure. UNVERIFIED until the owner adds the listener secrets and one run is green.

# Nandha Music — Version History

Simple maintenance history: which version fixed which issue.

## Version rule

- PATCH = bug fix (`1.1.1`)
- MINOR = feature (`1.2.0`)
- MAJOR = big change (`2.0.0`)
- Every merge bumps the version and adds the issue fixed here, in
  the same PR.
- `package.json` is the source of truth. `package-lock.json`, the
  latest entry below, generated `version.json`, and Settings →
  About → App version must show the same version.
- After merge + deploy, tag the release `v<version>` in Git.

## [Unreleased] - 2026-12-27
### Fixed
- Fixed the live signed-in synthetic: `synthetic.yml` never passed `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` to Playwright, so every scheduled run failed at its first assertion and signed-in playback on the live site was never checked after any deploy. Regression: `syntheticWorkflowContract.test.js` (fails without the fix). Enterprise upgrade (22 Dec 2026): `deploy.yml` now runs the signed-in synthetic on the live site right after every deploy and rolls back on failure (missing listener secrets = visible UNVERIFIED warning + job summary, never a silent pass); `synthetic.yml` runs every 30 min (was 6 h) and opens/updates a GitHub issue when it fails (free alert, repeat comment at most every 6 h). Still needs `E2E_LISTENER_EMAIL` / `E2E_LISTENER_PASSWORD` secrets (owner) for a first green run.

### Changed
- CI: denoland/setup-deno 2.0.2 -> 2.0.5 (Dependabot #187); gate jobs and assertions unchanged.

## [1.2.74] - 2027-01-02

### Fixed
- Gate rules five-scope batch (PR #252): Lighthouse CI job no longer `needs: check`, so it runs on every PR and is never skipped when the check job fails (regression gate in `protectionGatesContract.test.js`); SQL tests 013/027/030 pgTAP assertions run on plain `postgres:16` CI via a raising shim in `supabase/tests/ci/00_supabase_shim.sql` (failed assertion fails psql, never a silent pass); `yaml` is now a direct devDependency for `deployPipelineContract.test.js`; `reviewTrack.contract.test.js` mock/import paths fixed for `src/lib/admin/`; version bump synced in `package-lock.json` and `docs/deployment-cross-check.json` `updatedForVersion` (Danger + pre-deploy gates).

## [1.2.73] - 2026-12-27

### Fixed
- HLS late-hijack (synthetic #51): shouldAttach guard before attachMedia, manifest timeout 15s->8s and first-fragment deadline 10s, both inside the engine 12s race, so a late HLS destroy can never reset the MP3 fallback src. Regression gate in hlsPlayback.test.js.

## [1.2.72] - 2026-12-27

### Fixed
- Synthetic #57 signed playback duration <=30s: HLS playlist must now be a complete VOD (ENDLIST + EXTINF total matching catalog duration) or playback falls back to signed MP3; player duration never shrinks below catalog on HLS window/durationchange; synthetic spec distinguishes HLS vs MP3 srcKind and carries final-state in assertion messages. Regression gate: hlsPlayback.test.js isCompleteVodPlaylist forced-failure cases.

## [1.2.71] - 2026-12-23

### Fixed
- OSV: updated pinned devDependency  12.3.3 -> 14.2.0 (latest passing the 24h Deno dependency-age gate; 14.2.1/14.2.2 are under 24h old), removing vulnerable parse-git-config and old @octokit packages; Gate Advisor dangerfile unchanged and still runs (Node >=20.18.1 required by danger 14, repo engines already satisfy it).

## [1.2.70] - 2026-12-23
- Gate Advisor 64/64 gates (run 51177171693): all 64 findings (dead-code 4, security 12, tests 36, docs 1, workflow 1, performance 10) locked as exact gates in `scripts/gate-advisor-64.contract.test.js` with finding -> gate -> proof mapping in `docs/6docs/gate-advisor.md`, forced-failure proof per category, exact performance line-budget ratchets, job-level workflow permissions lock (S8264), and `editor-sections` docs. Re-scan: 64 -> 0 findings. No seed, no CAPTCHA change.

## [1.2.69] - 23 Dec 2026
- Gate Advisor (Danger JS + reviewdog) added; see docs/6docs/gate-advisor.md.
- Gap fix (PageSpeed/ZAP/axe, gate-first): lazy shell chunks (MobilePlayer/Aarti) inside ErrorBoundary so a stale-shell chunk 404 cannot crash the app/remove <main> (landmark-one-main + errors-in-console root cause), vite:preloadError one-reload recovery, build-scoped edge cache key, source maps emitted (valid-source-maps), middleware sitemap security headers (ZAP 10021/10035, bypassed _headers), CSP Sentry ingest host pinned exact (ZAP 10055 wildcard notice; COEP credentialless kept — require-corp would block Supabase covers with no CORP header), axe chromium cache + 25m timeout. Gate: gapFixGate.test.js 7 assertions, RED 7/7 before fix. Synthetic secrets missing (names only): VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, E2E_LISTENER_EMAIL, E2E_LISTENER_PASSWORD. Deploy PageSpeed 1.0 + ZAP green = UNVERIFIED until deploy/scan proof.
- Blocker fix (deploy #63-65 PageSpeed gate + workflow hardening): section-row scroll regions keyboard-focusable labelled regions (axe scrollable-region-focusable, accessibility 0.97 root cause) with sectionRowA11y regression test; workflow fixes zizmor 52->0 (persist-credentials false all checkouts, template-injection env vars, adhoc installs removed), actionlint SC2034 fixed, mutation gate Node 20->22; devDeps @vitest/coverage-v8 + @aws-sdk/client-s3 pinned in lockfile so npm ci provides workflow tools. PageSpeed gate thresholds unchanged, no bypass. Best-practices 0.96 exact audit + deploy/mutation green runs = UNVERIFIED until parent browser deploy proof.
- Stryker full-list (no version bump, gate/test-only): mutation scope expanded 5 -> 10 files (added queueUtils/playerUtils/playerHelpers/playlistOrder/userPlaylists), boundary tests added (mutationBoundaries + redisGuard/signedAudio/coverUrl/userPlaylists exact edges), expanded score 76.39% -> 86.25% (1126 killed, 162 survived, 18 no-coverage), thresholds.break raised 80 -> 85, forced-failure break=99 exit 1 proof. Anti-loop system: 10 main loop issues table with lock/proof status in docs/6docs/08-Gate-Rules.md, contract-tested none missing. First manual mutation workflow run = UNVERIFIED owner/browser step.
- Anti-issue-loop chain added with existing tools (no version bump, gate-only): regression/bug issue forms (required buildId/recurrence/gate-missing, labels regression/repeat/gate-missing), PR template root-cause/regression-test/forced-failure fields, DB RLS anti-loop SQL gate (RLS-on every public table, no permissive write policy, two-user IDOR on liked_tracks) in existing CI sql job, workflow-hardening contract (all actions SHA-pinned, permissions, no pull_request_target), Dependabot github-actions ecosystem, alert threshold logic (dead-man heartbeat, Redis fallback=degraded, play p95>1.5s). External alert firing + ruleset enforcement + actionlint/zizmor/Scorecard workflow = UNVERIFIED owner/browser steps, named in docs/6docs/08-Gate-Rules.md.
- Fixed PageSpeed image delivery 384182 > 131072: cards/Home/Discover/Playlists/Artist now render coverSmall; pre-v2 live covers map to shipped 400px WebP variants under /assets/covers/ (23.6+26.3+39.7 KB, total 89.6 KB vs ~442 KB of 800px covers), Redis Edge mirror updated, budget guard test added. PageSpeed thresholds unchanged, no gate bypass.
- Fixed live-host covers broken in-page (direct load OK): service worker routed every supabase.co request to the API branch (5s abort) before the cover branch. Worker no longer intercepts cross-origin cover images, caches bumped v6->v7, SW regression tests + live-cover gate scrolls lazy covers (broken=0). Other 6 documents checked, no change.
- Fixed broken covers permanently: dead old Supabase host cover URLs in stale cache heal to live host in coverUrl.js, cache version bumped v1->v2 to purge stale localStorage/Redis catalogs, regression tests added. Broken-image gate already in live-cover E2E (naturalWidth=0 fails).
- Added proprietary copyright LICENSE, all rights reserved; no code, design, branding, logo, or content reuse without prior written permission. Docs-only, no version bump.

## [1.2.68] - 20 Dec 2026
- PR #165 (Deploy run `50645875250`, live `b1cd89f`): Playwright 25-route × 4-viewport (`1440`, `1280`, `390`, `320`) UI/UX overlap & alignment audit found sticky topbar overlap on scrolled `320×568` `/discover` (`scroll-padding-top: var(--topbar-h, 60px)` added on `html` in `src/styles/theme.css`, regression test in `clsReserves.test.js`). Preserved intentional `<=360px` `101px` topbar reserve (`Sign in` hidden), `61px` mobile topbar CLS reserve, and `404` middleware. Verified **50/50** on preview (`2.8m`) and **50/50** on live (`2.8m`), live `version.json` at `1.2.68` (`b1cd89f`).
- Deploy #44 CLS: inline reserve styles on topbar/actions/auth (CSS cascade was not applying on signup/artist), login captcha slot height 186 inline. Regression contract. Security Scan disabled preview-only.
- PR #161 & PR #163 (Deploy #47, run 50635307519): fixed `functions/_middleware.js` `handleRequest()` alias 301 redirects (`/signup`, `/artist`, `/press`, `/about`) to use `url.origin` instead of hardcoded `SITE` (and fixed `reqUrl.origin` ReferenceError); fixed `src/pages/MixPage.jsx` loading skeleton DOM order so `.page-head` (child 0) and `.list-stack` (child 1) stay stable across loading -> loaded; added runtime `onRequest` regression test in `src/lib/__tests__/clsReserves.test.js`. Verified **50/50** on `E2E cover gate on preview`, **50/50** on `E2E cover gate on live site`, and live `https://nandhamusic.pages.dev/version.json` at `1.2.68` (`9cd5864`).

## [1.2.67] - 20 Dec 2026
- Deploy #43 cover CLS source fix: topbar actions selector typo (.topbar.topbar__actions never matched) corrected so nowrap/44px reserve applies; auth loading skeleton min-width; detail-head reserve 184px; discover-card body min-height 200px; login captcha slot always reserved (was collapsing when CAPTCHA disabled, shifting submit). Regression contract in clsReserves. Security Scan stays disabled, preview-only.

## [1.2.66] - 20 Dec 2026

- Deploy #41 (main 272377f, after #157) stopped at the preview cover gate: /signup mobile 0.126, /artist mobile 0.288 / desktop 0.098, /signup 320px 0.197 (live untouched, rollback not needed). Largest source in the report: the footer entering the viewport (0.2338 on /artist, 0.03 on /signup) when a short page replaces the lazy skeleton. Fix: footer keeps its box but is invisible until initial data loads finish (`useIsFetching`, data undefined). A node that appears is not a layout shift.
- Cover gate failure report now also carries the shift time, a 5-level DOM path per source and a `chrome` block (what stacks above `<main>`, main/footer position). Budget unchanged (0.05). The remaining signup button shifts (+73/-126 px) and the topbar first shift are not reproducible with the mock backend; this report names them on the next preview run.
- Not proven: live CLS (UNVERIFIED until a deploy passes the cover gate).

## [1.2.65] - 20 Dec 2026

- Deploy #40 cover gate CLS fix: CI mock now delays site-settings/session/catalog like preview and enforces CLS <= 0.05 in CI (was annotation-only); async layout reserves for topbar auth, footer, captcha slot, discover card and mix hero; login hides captcha while settings fetch. Assertions unchanged, Security Scan stays disabled preview-only.

## [1.2.64] - 20 Dec 2026
- Reserve the signup/loading geometry, keep the 186px Turnstile slot stable (including its status), and use the same artist-shaped skeleton during lazy loading and data loading. Keep the topbar auth footprint fixed across session states.
- Report source nodes and before/after boxes for `/signup` and `/artist/nandha-music` at 320px, 390px, and 1280px; enforce the unchanged CLS budget of 0.05 in the cover gate.
- Ignore only challenge-platform console messages, the exact Turnstile PAT 401, and challenge-host DNS failures on auth routes. App-origin errors and unrelated responses still fail.
- Add unit and E2E regression coverage. Local mock E2E measured CLS 0.000 at all six route/viewport pairs with zero layout-shift entries and zero console/network/page violations; this run had no Turnstile site key. Post-fix preview measurements remain unverified because the preview hostname did not resolve from this environment.

## [1.2.63] - 19 Dec 2026
- Fix Home CLS: the generic lazy-route fallback showed the footer at y=740px before Home's 2,050px loading panel moved it below the viewport. The Home-specific fallback now reserves that panel height; mobile Slow-4G Lighthouse source was `footer.app-footer` (previous CLS 0.1008505467800729). Updated local Lighthouse runs measured CLS 0 / 0 / 0; budget stays at 0.08.
- Add a delayed-Home-chunk E2E regression gate that verifies the footer reserve and observed Home CLS; no Lighthouse threshold or assertion was weakened.

## [1.2.62] - 19 Dec 2026
- Fix E2E visual baseline drift: keep committed PNGs and their base64 mirrors identical, and fail setup on divergence instead of silently comparing stale screenshots. Refresh affected mirrors for the CLS layout fix.
- Fix listener playlist reorder coverage by selecting the exact one-song playlist row; preserve the order and saved-toast assertions.
- SQL, lint, build, and existing E2E thresholds/assertions are unchanged; no product runtime behavior changed.

## [1.2.58] - 19 Dec 2026
- 20-row PRD mismatch fix: Tamil lyrics SQL gate 039, Daily Mix/Aarti/HLS/PR-template/doc-claim contracts, matrix resolution table with honest UNVERIFIED blockers (secrets, phone, MFA, drills).
- Listener reorder flaky fixed genuinely: catalog refetch no longer resets playlist order override; applyOrder re-reads persisted user playlists; E2E waits dialog close + both rows + saved toast with real timeouts; regression contract added.
- Deploy #34 cover 44/48 CLS fix from measured layout-shift sources: captcha widget/notice hidden while site settings load (default-ON flash caused signup CLS 0.126), topbar/footer/discover-card CLS reserves (artist 0.288, mix 0.069). Assertions unchanged.
- Gate-rules one-time audit: PR gates 10/10, deploy gates list, PRD matrix in docs/6docs/07-PRD-Gates.md; Security Scan stays disabled by owner order, preview-only target. Correction: v1.2.57 changelog signup-noise line had no matching diff.

## [1.2.57] - 19 Dec 2026

- Deploy #33 E2E cover fixes: main min-height reserve + Turnstile 65px reserve + detail skeleton 60vh (artist/mix/signup CLS), search test navigates via Search link, signup auth-route Turnstile noise. CLS/search assertions unchanged.

## [1.2.56] - 19 Dec 2026

- Deploy gate: wait for Cloudflare preview asset propagation before SEO/API/PageSpeed/cover gates. New scripts/wait-preview-assets.mjs polls cache-busted version.json (commit must match deploy SHA) and every hashed JS/CSS asset in index.html until all return 200 (max 6 min, then fails). Fixes deploy run 50502866307 PageSpeed best-practices 0.96 from stale JS 404. Gate thresholds unchanged, no bypass. Regression test scripts/lib/previewAssets.test.js.

## [1.2.55] - 19 Dec 2026

- Deploy #29 cover gate (40/48) fixes: _routes adds /mix/* and /playlist/* (weekly-mix direct link was 404); Turnstile widget mounts only after site settings load (no console/CLS flash when CAPTCHA disabled); DetailLoading reserves viewport height (artist CLS); cover gate treats all third-party Turnstile console lines as known noise.

## [1.2.54] - 19 Dec 2026

- Sentry redis_network fix: automated gate browsers no longer report Redis failures to Sentry (59 events were 100% HeadlessChrome on gate-preview, release b36331d); real-user Redis failures still report. Regression test added. Sentry alerts routed to officialnandhamusic@gmail.com.

### Fixed
- Deploy #28 cover gate: PostHog no longer initialises in automated (webdriver) browsers, so its bot-user-agent console warning cannot fail the console 0/0 gate; real-user analytics unchanged and bot events were already dropped by PostHog. Regression test added.
- Cover gate races: home detail links are polled until the async catalog renders (still required > 0); search asserts the main searchbox (header + page searchboxes made the role locator ambiguous on desktop); Cloudflare Turnstile third-party Debug console lines are known noise like the existing PAT 401, error/warning still fail.
- PRD gate matrix (PR #145) merged with main; version bumped to 1.2.54.

## [1.2.53] - 2026-12-19

- docs/6docs/07-PRD-Gates.md: every PRD line mapped to the gate that enforces it (GATE / PARTIAL / MANUAL / NONE / UNVERIFIED) with open actions. `prdGatesContract.test.js` fails CI when the matrix names a file that does not exist; `freeTierContract.test.js` blocks payment SDKs (PRD: free tier only).

## [1.2.53] - 19 Dec 2026
- Gaps gate E2E (`e2e/gaps-gate.spec.js`): deploy proof via version.json, logo bare-N check, console error/warning 0/0, LCP budget <4000ms.
- Deploy #27 PageSpeed gate fix: preview SEO assertions check every SEO audit except platform-noindex is-crawlable (production categories:seo=1 unchanged); Edge Functions allow Cloudflare preview origins for CORS.
- Pause during buffering/loading records pending-pause intent, applied on playing (playerPauseBuffering regression).
- Mobile 390px UX gate in CI E2E (e2e/mobile-390-ux.spec.js): overflow, bottom-nav fit, tap targets, clipped text.
- CAPTCHA disabled both sides by Sathiya approval; login PASS admin 12/12 parent-verified. Security Scan remains disabled at his order.


## [1.2.52] — 19 Dec 2026
- **API gate mint payload fix (deploy run #26):** preview API gate sent the first track UUID as `track` to `get-audio-url` action=preview, which requires `<slug>.mp3` and refused 403 `track_not_allowed`, skipping production after SEO gate passed. Gate now selects `id,slug` and sends `previewMintTrack({slug})` (`scripts/lib/apiGateMint.mjs`); regression `scripts/lib/apiGateMint.test.js`.

## [1.2.51] - 2026-12-19

- **SEO preview gate fix (19 Dec 2026, deploy run #25):** Cloudflare adds `X-Robots-Tag: noindex` to every preview deployment, which failed the preview `public pages indexable` check and skipped production. `scripts/seo-gate.mjs` now exempts only that platform header on `*.nandhamusic.pages.dev` preview hosts (`scripts/lib/seoGate.mjs`); meta noindex still fails anywhere and production hosts (`nandhamusic.pages.dev`, custom domain) stay strict. Regression: `scripts/lib/seoGate.test.js` (preview pass, production noindex fail). Security Scan (ZAP/ffuf/sqlmap) targets `gate-preview` preview only, never production; scanner paths outside `public/_routes.json` include list stay static and do not invoke Functions.
- feat(gate): E2E cover gate `e2e/live-cover.spec.js`: every public route x 390/1280 (status, zero console/page/CSP/network errors, overflow, image alt, control names, one h1, tap targets, CLS <= 0.05 on real deployments), detail pages discovered from Home, card play < 1.5 s, pause, next, previous, as-you-type search, nav links, real 404. Runs in PR CI (mock), as a deploy-stop on the preview, and after deploy on the live site (failure rolls back). `src/lib/__tests__/coverGateContract.test.js` fails CI when a route in App.jsx is not covered.
- fix: Home track cards and Song-of-the-day started a one-track queue, so Next/Previous were disabled. Cards play inside their section list; the cover gate fails without this fix (verified).

## [1.2.50] - 2026-12-18
- fix(security): CodeQL hostname URL checks, canonical same-site, https image/audio src validation. Deploy pending Workers quota reset 19 Dec 5:30 AM IST.

## [1.2.49] - 2026-12-18
- fix(gate): Nandha quality gate naming cleanup, coverage floor 70/67/64/60, COEP credentialless, Upstash CSP host pinned, E2E detail routes, boot HTML-regex CodeQL fix. Deploy pending Workers quota reset 19 Dec 5:30 AM IST.

## [1.2.48] - 2026-12-18- fix(test): sitemap gate accepts generated catalog slugs/lastmod (deploy build regenerates sitemap from DB; static 7 + catalog 7 = 14 URLs unchanged). Docs: CHANGELOG, deployment cross-check.## [1.2.47] - 2026-12-18
- feat(gate): Nandha quality gates — architecture layer-violation lint (scripts/check-architecture.mjs), API contract OpenAPI lint + breaking-change diff vs baseline (docs/openapi.yaml, docs/api-contract-baseline.json, scripts/check-api-contract.mjs), coverage floor ratchet lines/statements/functions >=20% branches >=15% (scripts/check-coverage-floor.mjs, pinned @vitest/coverage-v8@5.1.2 in CI/deploy), race/shuffle test seeded shuffle run in pre-deploy, zero-warning lint (oxlint --max-warnings 0) + type-check already enforced, security automation already PR/push/weekly (security-scan 13 jobs + CodeQL + Dependabot), release automation tag-to-release with version/changelog gate (.github/workflows/release.yml). All wired into pre-deploy-check.sh: gate fail = deploy stop, no skip. Docs updated: TRD, Implementation Plan, architecture, feature inventory, deployment cross-check, CHANGELOG.

## [1.2.46] - 2026-12-18
- fix(edge): remove overlapping /artist/ rule from public/_routes.json (25 rules) — v1.2.45 production deploy failed Cloudflare error 8000057 overlapping rules; /artist/* already covers /artist/. Regression: pagespeedGate.test.js routes-overlap contract.
- ci(gate): deploy-stop preview gates before production deploy — PageSpeed (lighthouserc.pagespeed.cjs: Performance >=80, CLS <=0.05, LCP <=5.5s ratchet target 2.5s, FCP <=1.8s, TBT <=200ms, unused JS <=256KiB, cache <=448KiB, image <=128KiB, SEO/Accessibility/Best Practices =100), SEO + Google Search Console pre-submit gate (scripts/seo-gate.mjs: title/meta/canonical/WebSite schema Nandha Music/favicon/sitemap exactly 14 + fetch ok/robots allow + sitemap line/noindex private only/unknown slug+path 404/internal links/HTTPS/mobile viewport/indexable+excluded lists), all-API read+write gate (scripts/api-status-gate.mjs), click-to-play gate enforced (no alert-only), E2E full-cover strengthened (all guest routes, admin tracks/new, nav/search/cards/share/next/prev, click-to-play <1.5s, mobile 390 + desktop, console zero). Gate fail = deploy stop, no skip. Docs: perf-budget, TRD, Implementation Plan, architecture, feature inventory updated.

## [1.2.45] - 2026-12-18
- fix(edge): scope Pages Functions invocation — public/_routes.json now includes only home, sitemap.xml, static SEO pages (discover/epk/privacy/terms/cookies/refund), track/album/artist detail, alias routes and /api/csp-report (26 rules). Before: no _routes.json, so the default include /* invoked the middleware for every static asset and unknown probe path (125,712 bot requests on 2026-12-17, Workers free-tier limit exceeded). Known app routes serve the SPA shell statically via public/_redirects with noindex/cache headers in public/_headers; unknown and probe paths get the new static public/404.html (+404.css) with a real 404 status, no Function invocation. Middleware edge cache: query-normalized cache key (bot cache-busting cannot force repeat DB subrequests), HEAD caching, stale-while-revalidate=3600 on prerendered pages, 60s negative cache for unknown detail slugs. Sitemap (14 URLs), share meta, unknown-slug 404, play/pause/next/prev/playlist/share/search/nav/cards/login/admin flows unchanged. Regression: middlewareScope.test.js scope gate. Docs: 6docs PRD/TRD/App Flow/Implementation Plan, architecture.md and feature-inventory-checklist.md updated.

## [1.2.44] - 2026-12-17
- fix(cls): consent reserve from first paint — CSS default --consent-banner-h (122px mobile / 84px desktop) + sync public/consent-reserve.js head script zeroing it for returning users; ConsentBanner sets explicit 0px when hidden. Root cause: React mounts after initial HTML paint, so the v1.2.39 useLayoutEffect publish still landed late and the footer shifted (live mobile home CLS 0.104-0.112). Regression: protectionGatesContract pre-paint reserve test.
- fix(search): TopBar search box is live while on /search (300ms debounce writes ?q=) — typing there used to need Enter, leaving the genre page up with no "No results" empty state for junk queries. Server search gets a 6s timeout so a hung RPC cannot strand the skeleton. Regression: protectionGatesContract topbar test.
- fix(a11y): tap targets >=44px — .tap-link, .settings-links a, and standalone mailto links (audit measured 24-32px / 20px). Meaningful alt text on Discover/Playlists/Album/Artist/PlaylistDetail/Search covers (audit: /discover 4, /playlists 1 missing). Regression: protectionGatesContract tap-target + alt tests.

## [1.2.43] - 2026-12-17
- test(types): TypeScript strict checkJS phase 1 — tsc 5.9.3 (dev only, no runtime/bundle change) type-checks 8 pure lib modules (toastId, guestGate, playlistOrder, trackUtils, coverUrl, sleepTimer, recentSearches, hiddenTracks) via JSDoc types in tsconfig.json allowlist; strict+checkJs+noEmit, wired into pre-deploy-check (CI lint+tests+build+e2e gate) + `npm run typecheck`. Gradual: grow the allowlist file-by-file, never remove a file to go green. Regression: typecheckContract.test.js.
## [1.2.42] - 2026-12-17
- ci(security): free vulnerability scan workflow `security-scan.yml` (owner order) — OWASP ZAP baseline + Nuclei against own live site only (hardcoded target, rate-limited, FAIL rules in `.zap/rules.tsv`, Nuclei gated on jsonl findings), Trivy fs HIGH/CRITICAL fixable CVEs, Semgrep SAST ERROR severity, Gitleaks full-history secrets, k6 light load (3 VU, home + version.json, thresholds), axe accessibility spec, bundle-size budget, lychee broken-link check on own sitemap, Katana crawl (fqdn scope, rate-limit 10, sensitive-path gate), ffuf sensitive-path fuzz (rate 10, SPA-baseline size filtered, json gate), SQLmap detection-only on own search param (level/risk 1, delay 1, no dump/enumeration; Supabase third-party never scanned), Dalfox XSS scan on own search param (workers 5, delay 100ms, verified/reflected PoC gate). PR/push/weekly/manual, read-only permissions, SHA-pinned actions. Regression: securityScanWorkflowContract.test.js. First green run + findings triage pending (not PASS by listing).

## [1.2.41] - 2026-12-17
- test(security): injection + sanitization gate — securitySourceScan extended to Edge/Pages Functions (no DOM/eval sinks), PostgREST .or() interpolation allowlist (regex-validated slug/path/key/track only, filter-injection block), SQL migrations no dynamic EXECUTE concatenation, search RPC ILIKE wildcard escape pinned, prerender HTML/JSON-LD escape pinned. Audit: SQL parameterized via PostgREST/RPC, React auto-escape, RLS + search_path pinned, CORS allowlist, upload magic-byte/size caps — no exploitable issue found, gate prevents regression.
## [1.2.40] - 2026-12-17
- fix(deploy): smoke propagation window — v1.2.39 deploy smoke failed on /assets/index-BYLRPCr7.css 404 and rolled back to v1.2.38 (live safe). RCA: asset existed in dist/ (shell-asset gate) and served 200 minutes later; Cloudflare Pages propagation outlasted the old 6x10 s retry window, shell was captured once (mixed deployment), hashed assets got a cache-bust query. Fix: shell/version/main-script/shell-asset checks retry 12 attempts with 5s->10s->20s backoff (~3.5 min), shell re-fetched every asset attempt, hashed assets fetched at exact URL. Truly missing asset still FAILs after the window. Regression: smokePropagationContract.test.js.

## [1.2.39] - 2026-12-17
- fix(cls): ConsentBanner publishes --consent-banner-h in useLayoutEffect (before paint) — useEffect landed after paint and footer/main padding shifted (live mobile home CLS 0.088-0.115, footer source). EPK photos reserve aspect-ratio 1 (press CLS 0.115).
- test(gates): protection gates all places — declare-gate extended to components/e2e specs/scripts/locales/Pages Functions (68 items inventoried); protectionGatesContract (every JSX img alt, search live-type debounce contract, CLS reserves, Lighthouse CLS budget + /epk URL); e2e protection-gates.spec (type-without-Enter search result, home+/press mobile CLS <0.05, DOM img alt every guest route).

## [1.2.38] - 2026-12-17
- feat(admin): Turnstile enable/disable toggle in Site Settings (site_settings.turnstileEnabled 1/0, default 1=active). 0=deactivate hides the widget on login/signup/forgot/resend and sends no captchaToken. App side only by design: Supabase Auth CAPTCHA (Attack Protection) stays a separate switch — admin shows a clear warning with the exact dashboard step, full disable needs both OFF, otherwise Supabase rejects token-less sign-ins. Audit: settings.update (migration 039) + activity log. Regression: turnstileToggle.test.js.

## [1.2.37] - 2026-12-16
- fix(cls): Home loading skeleton mirrors loaded layout (real greeting/streak/tabs shell + reserved Song-of-the-Day/mixes panel height). Root cause: short popular-only skeleton, catalog arrival inserted streak/tabs/SOTD above and #home-panel shifted (live CLS 0.092, panel 0.087). Lighthouse CLS budget ratchet 0.12 -> 0.08, live target <0.05. Regression: homeCls.test.js.
- fix(security): Dependabot glob (moderate) + minimatch (low) — @lhci/cli 0.16.1 -> 0.17.0 drops rimraf/glob@7.2.3/minimatch@3.1.5 (chrome-launcher 1.2.3), glob 14.0.6 -> 14.0.9, minimatch 11.0.9 -> 11.0.13.
- test(e2e): full-cover spec — guest routes + home tabs/play buttons, signed-in listener routes, signed-in admin every section (12), mobile 390 + desktop 1280, zero-console gate on every page.

## [1.2.36] - 2026-12-16
- fix(console): CSP connect-src adds https://eu-assets.i.posthog.com — PostHog SDK config fetch was CSP-blocked on consent-accepted sessions (2 console errors, literal puppeteer capture 16 Dec 2026; guest routes clean). Regression: securityHeaders.test.js.
- proof(monitoring): api_error live capture verified — synthetic Supabase REST 500 via request interception (no production data touched) produced api_error to PostHog EU (supabase-database, 500) 16 Dec 2026 ~21:01 IST.

## [1.2.35] - 2026-12-16
- perf(lighthouse): render-blocking CSS 3 requests -> 1. Report 16 Dec 2026 (Perf 95, FCP 2.0s, LCP 2.4s): fonts.css + boot-guard.css + index CSS cost ~1070ms render-blocking. fonts/boot-guard styles moved to src/styles/ and bundled into the single index CSS (Vite link in built HTML, so prerender/boot-guard still apply pre-JS; CSP style-src 'self' unchanged, no inline style). Regression: securityHeaders.test.js forbids the separate links returning.
- perf(edge): document latency root doc 940ms — home/static/detail/sitemap prerender did 3 Supabase fetches per request. Pages Function now stores prerender responses in Cache API (300s, GET public routes only, never /api//admin/noindex). Regression: seoSpeed.test.js isEdgeCacheable.
- perf(build): target es2022 (legacy-JS insight), /assets/*.png cache 1d -> 30d (cache insight). Unused-JS 322KiB in the report was mostly the user's AdBlock extension; own unused is Sentry esm chunk (lazy idle, already deferred) + index shell — no safe cut without dropping monitoring. Source maps stay private: Sentry upload + delete-after-upload, never served (valid-source-maps Lighthouse fail is accepted security tradeoff).

## [1.2.34] - 2026-12-16
- fix(posthog): track_played fires at actual play start (audio 'play', once per track load, repeat/stop reset), not after 30 s listened. Root cause: it was wired to the DB play-count branch, so short plays/pauses/next-taps never reached PostHog (live verify 16 Dec 2026: $pageview/play_timing/heartbeat_status arrived, track_played did not). 30 s rule stays DB recordPlay only. Regression: posthog.test.js (helper + PlayerContext contract).
- fix(console): shell-asset gate (every local href/src in built index.html must exist in dist/) + smoke fetches fonts.css/boot-guard.css/icons/manifest live — both 404ed in console 16 Dec 2026 while smoke stayed green; font preload-unused warning was the same fonts.css 404. Sentry beforeSendTransaction -> beforeSendSpan scrub (SDK v11 stream ignored the old hook, console warning). Edge lazy-image Intervention is browser-only (loading=lazy + width/height present).
- feat(monitoring): all-API api_error capture — Supabase Database/Auth/Storage via central fetch classifier in supabase.js (auth wrong-password 4xx excluded), delete-account + publish-scheduled caller capture, Upstash Redis GET capture, Tigris final-unplayable capture; get-audio-url/redis-cache already captured. PostHog/Sentry self-failure via heartbeat (documented). Inventory table: docs/monitoring.md (11 APIs, method + last proof). Regression: supabaseFetchTimeout.test.js classifier + redisGuard contract.
- fix(redis): redis-cache Edge Function learns coverSmall (TRACK_FIELDS + verified-value rebuild + smallCover mirror). Root cause: v1.2.31 mapTrack added coverSmall, Edge allowlist did not, so every signed-in Home SET 400ed value_not_allowed while heartbeat Redis ping stayed OK (silent disconnect, DevTools screenshot 16 Dec 2026 20:16 IST). Write-proxy failures now capture PostHog api_error (status+op only) + Sentry report — never silent. Regression: redisGuard.test.js field contract (mapTrack keys subset of TRACK_FIELDS) + Deno coverSmall SET/forged tests. Edge Function must be redeployed in Supabase for the server half.
- fix(ci): live playback check measure corrected — catalog read is untimed setup (Home loads it before any tap), timed path is mint -> first audio bytes x3, gate is the median (attempt 1 absorbs cold DNS/TLS/Edge; one spike cannot roll back a good deploy; median over 1.5 s still fails). Old method timed cold catalog+mint+audio from the CI runner: 2522 ms too_slow while live play_timing was 806/808 ms. Per-leg mint/audio ms + catalogSetup now logged. Regression: prRulesGate.test.js. PLAYBACK_GATE_ENFORCE=true is safe to set after this deploy proves median PASS (browser/repo-variable step).

## [1.2.33] - 2026-12-16
- feat(monitoring): PostHog api_error (service/status/code only, throttled), play_timing (ms + slow>1500 flag), heartbeat_status (state-change/fail/sampled-ok, incl. Redis), app_version super property for deploy visibility. No PII/secret, consent-gated.
- fix(play): signed-in mint prefetch while online (guest-only prefetch made signed-in clicks pay full mint, Song of the Day >10s Loading 16 Dec 2026); offline guard keeps seeded-token 401 out of console. Regression: signedAudio.test.js.
- fix(sw): drop '/index.html' from APP_SHELL precache (Pages serves shell at '/' only; /index.html 404 killed SW install via atomic cache.addAll on every load), per-entry precache, cache v6, ship public/favicon.ico (was 404). Regression: swShell.test.js.
- PostHog E2E monitoring (PR #115 wizard, fixed): posthog-js slim SDK lazy-loaded only after cookie consent (pageviews, masked autocapture, web vitals, 10 product events, exceptions, logs; no session replay, no identify/email, memory-only persistence, query strings stripped). Wizard failures fixed at root cause: console.error removed (zero-console gate), feature inventory lists posthog.js/posthogSdk.js, 6docs updated (pr-rules R2), posthog-js pinned exact 1.461.0 (1.463.0 was <24h old and Deno's minimum-dependency-age policy blocked the edge-test job), package-lock restored (wizard had pruned optional platform deps), index chunk back inside budget (698 kB; SDK is a 259 kB consent-only lazy chunk, total budgets re-based measured +10%), old fetch sender no longer double-counts PostHog events, deploy reuses existing VITE_ANALYTICS_KEY secret (no new secret needed).

## [1.2.32] - 2026-12-16
- PostHog "unknown" root cause: deploy workflow never passed `VITE_ANALYTICS_*` to the build, so production shipped analytics unconfigured. Workflow now passes provider/url/domain/key secrets and `check-production-config` proves them in the bundle; admin heartbeat shows honest "PostHog off" when unconfigured (never unknown), and configured now requires the provider key.
- Site Settings wiring: announcement banner + Artist Pick now render on Home; bio (Ta/En), press photos and contact email now render on /epk (settings win, authored copy is fallback). Before, settings saved to DB but showed nowhere.

## [1.2.31] - 2026-12-16
- Cover resize free route: Cloudflare /cdn-cgi/image 404s on pages.dev (no zone) and Supabase image transforms 403 on the free plan (both measured live 16 Dec 2026; covers were 144-155 KB at 800px), so cover uploads now also store a 400px WebP sibling (`-v2-400.webp`, best-effort, never fails the save) and track cards/rows load it with an onError fallback to the 800px cover. Older covers without the `-v2` marker are unchanged; re-uploading a cover in admin backfills its small variant.

## [1.2.30] - 2026-12-16
- Process gaps closed in code: CI job `pr rules` (`scripts/check-pr-rules.mjs`: a fix PR must add a regression test; runtime code changes must update docs/6docs), post-deploy `scripts/live-playback-check.mjs` (catalog -> mint -> first audio bytes < 1.5 s; alert-only until `PLAYBACK_GATE_ENFORCE=true`, then rolls back), `docs/6docs/00-RULES.md` listing every rule with what enforces it (GATE / MANUAL / UNVERIFIED), and scheduled signed-in playback synthetic (`.github/workflows/synthetic.yml`, 6-hourly; needs listener secrets, unverified until first green run).
- N+1 batch fix: admin album membership sync and sign-in library merge (likes/follows/playlist pull) now use chunked `.in()` batch writes/reads instead of one request per track/artist/playlist.

## [1.2.29] - 2026-12-16
- Redis silent-fallback fix: failure Sentry-reported, smoke/monitor + production-config PING gates, admin heartbeat (60s, last-checked/stale, strict Edge check, Redis/Auth/Sentry/PostHog status, role unknown honest).
- Home card title overflow fix (Tamil title cropped outside card).

## [1.2.28] - 2026-12-15

- HLS playback: attach resolves on the first buffered fragment (a fatal error before it falls back to MP3 immediately), the MP3 signed URL mints in parallel with the HLS try, and buffering (`waiting`) shows a spinner without disabling pause.
- Player controls: tapping the current track card/row toggles pause/resume preserving queue and position; prev/next preserve paused state; repeat-off no longer wraps at the queue ends. Regression tests added.

## [1.2.27] - 2026-12-15

- HLS encoder: blank env vars use defaults; empty REST bodies no longer fail encodes. Helper + tests.
  
## [1.2.26] - 2026-12-15

- Library playlist header counts total songs (was playlist count labelled songs); empty playlist says "No songs in this playlist yet".
- Permanent build env gate in pre-deploy (real Supabase URL, no placeholder) + repo deploy script always fresh dist via wrangler.

## [1.2.25] - 2026-12-14

- Fast play: Home idle-prefetches signed-URL mints for first tracks (click no longer waits 1.2-1.8 s mint), HLS try capped at 800 ms before MP3 fallback, preview mint DB+Tigris HEAD parallel with 60 s HEAD cache.

## [1.2.24] - 2026-12-14

- Home/Discover polish: no trailing "·" when release date/album/title is missing; empty mixes (0 songs, e.g. Daylist outside its window) are hidden instead of showing a disabled Play button.

## [1.2.23] - 2026-12-14

- Admin Dashboard Top 5 tracks now show Draft/Published status badges (cherry-picked from the APK branch) + narrow-WebView mobile E2E checks.
- Mobile UI (Emil review): Sign up CTA stays visible at 320px (ghost Sign in hides instead), track/skeleton cards keep a consistent ~2.2-card peek at 320/390px, consent banner height-capped so it never covers the bottom nav.

## [1.2.22] - 2026-12-14

- Encrypted HLS (AES-128) for protected songs, free tier: migration `038_audio_keys` (service_role-only keys), `encode-hls` manual workflow + `scripts/encode-hls.mjs`, `hls-manifest` action in get-audio-url (same auth/rate/mint accounting as `full`), lazy hls.js player (`src/lib/hlsPlayback.js`) with automatic fallback to the signed MP3 path, optional `HLS_ENFORCE`. CSP `connect-src` gained `blob:` for the playlist/key. Stops casual single-file download; not DRM. Needs owner setup + live proof before it is relied on (docs/audio-security.md).

## [1.2.21] - 2026-12-14

- UI/UX: the standalone links "Forgot password?" and "Back to sign in" were 20px tall; now at least 24px (WCAG 2.5.8) via `.tap-link`.
- Soft-404 middleware matches routes case-insensitively, like React Router, so `/Library` no longer gets a false 404 status.
- `/api/csp-report` rejects bodies over 16 KB by Content-Length before buffering them.
- SQL test 023 used a UTC date for the future-release check while the gate is IST (migration 032), so CI failed daily after 18:30 UTC; the test now uses the IST day.
- delete-account: storage cleanup (Supabase + Tigris) now has a 45 s total budget, so a slow or hung bucket can no longer stop `auth.admin.deleteUser` and trap the user in an account they asked to delete. Source-contract test added.
- E2E: the admin sign-in helper waits for the /admin redirect to settle before `page.goto`, removing a post-login redirect race (app deep-link reload verified 8/8 correct).
- Artist submit: if the cover upload, duration probe or DB insert fails after the audio upload, the orphan `audio/submissions/<uid>/<slug>.mp3` is removed through a new `delete-submission-orphan` Edge action (caller's own key only, 409 when a track references it); 3 Deno + 2 vitest tests.
- Likes sync: unlikes now have tombstones (like follows/playlists), so an unlike whose remote delete never landed is no longer resurrected by the sign-in merge. Remote id/slug lookups are chunked (100) so large libraries no longer overflow the request URL and silently stay unresolved.
- Audio anti-scraping (migration 036, free, no new service): `record_audio_mint` now also refuses a NEW distinct track once a user has minted 40 distinct tracks in an hour or 150 in 24 h, so walking the catalogue to download it stops quickly; replays and normal listening are unaffected. Apply 036 on production. See docs/audio-security.md for the layers and the honest limits.
- Admin review: the reject note is trimmed and capped at 500 characters (input maxLength + `reviewTrack`), so an unbounded note can no longer be stored and copied into the audit log. Royalties CSV export re-audited: formula injection already neutralised, truncation guarded.
- Track page artist/album links get a 24px hit area via a layout-neutral pseudo-element (`.tap-area`).
- Bug hunt result: no XSS sinks, no unsanitised external hrefs, no horizontal overflow, console errors, unlabeled controls or missing h1 on 19 routes at 390 and 1440 px (mock backend).

## [1.2.20] - 2026-12-14

- Favicon for Google: build now also generates a real 48x48 icon and index.html declares 48x48 + 192x192 (multiples of 48 px, Google's rule) next to the 1080 original, so search results can show the orange N instead of the generic globe.

## [1.2.19] - 2026-12-13

- SEO pending batch: speed code-splitting (Tamil/Hindi locale tables, Search page, MobilePlayer and Aarti watcher are lazy chunks; admin CSS no longer rides the guest shell), richer album prerender (per-track credits, total playing time, other-album links) and Tamil brand text on the artist prerender. Release-date schema stays DB-true only — no invented dates.

## [1.2.18] - 2026-12-13

- Static-route SEO (v1.2.17 re-audit find): /discover, /epk, /privacy, /terms, /cookies, /refund now serve their own raw-HTML title/description/canonical + prerendered body + BreadcrumbList instead of the homepage title/canonical.

## [1.2.17] - 2026-12-13

- SEO prerender + schema + speed batch: raw-HTML MusicRecording/MusicAlbum/BreadcrumbList JSON-LD (stable @ids, DB-true facts only), crawler-visible prerendered body on home/track/album/artist (credits, DB Tamil lyrics, descriptive internal links), complete MusicGroup sameAs (Spotify/YouTube/Instagram/Facebook/Threads), real 192x192 + 512x512 manifest icons, speed fixes (192px UI logo, Sentry SDK deferred to idle, eager Song-of-the-Day cover, font preload).

## [1.2.16] - 2026-12-13

- Small SEO gap batch: no duplicate brand in artist/album titles, sitemap lastmod from real updated/release dates (never fake today), richer track meta + absolute og:image without wrong size hints, brand homepage H1, noindex app/private routes, alias 301 redirects, fallback sitemap synced to 14 URLs without /search, meaningful Home image alt text.

## [1.2.15] - 2026-12-13

- WebSite JSON-LD (name "Nandha Music") + explicit square favicon size so Google search shows the Nandha Music name and orange N logo instead of the pages.dev host name.

## [1.2.14] - 2026-12-13

- Google Search Console site-verification meta tag added for indexing submission.

## [1.2.13] - 2026-12-13

- Edge SEO middleware gets public Supabase vars via wrangler.toml so dynamic sitemap/per-route meta run on direct-upload deploys; artist meta query fixed.

## [1.2.12] - 2026-12-13

- SEO/speed P0: dynamic edge sitemap with released catalog URLs, per-route prerendered title/meta/canonical/OG for track/album/artist, keyword home title, transliteration-first track titles, smaller logo variant, descriptive cover alt text.

## [1.2.11] - 2026-12-12

- Workflow security: Cloudflare token scoped to deploy steps only, wrangler pinned 4.54.0, rollback curl --fail, publish-scheduled no longer logs response body.
- Future releases no longer leak via Artist albums, server search (client + migration 035 IST gate) or curated playlists.
- Guest preview clip: created server-side on review approve and backfilled on edit/save of old tracks without re-upload; failed-save orphan audio cleaned up; slug 409 shows a specific message.
- Song of the Day uses Asia/Kolkata day for every listener.
- search_misses 90-day retention (migration 035 cleanup RPC/cron) + Privacy disclosure.
- delete-account paginates Tigris/Supabase submission cleanup beyond 1000 files.
- Page titles for Home, Liked, Playlists, Login, Forgot/Reset password, Mix.
- Soft-404: unknown routes/assets return real 404 (Pages middleware); build-time sitemap adds released track/artist/album URLs when Supabase env is present.
- Gold ::selection on web.

## [1.2.10] - 2026-12-11

- Fixed route aliases: /signup, /press, /artist and /about no longer 404; Library page title/meta; Threads handle updated to @nandhamusic.official; sitemap lastmod refreshed.

## [1.2.9] - 2026-12-11

- Combined PR #79 guard: admin play_events reads cap at 100k rows; Royalties shows a shorter-range error (en/ta/hi) instead of a partial payout total; Dashboard/Analytics hide truncated data.

### Fixed (E2E bug + security batch)

- Security: get-audio-url, redis-cache and publish-scheduled verify the
  JWT server-side (no longer trust the gateway toggle alone);
  `supabase/config.toml` pins verify_jwt = true for all 4 functions.
- Song protection: the service worker no longer serves pinned full songs
  to a direct `/pinned-audio/*` request; sign-out clears offline audio,
  queue and now-playing.
- Share links no longer leak `?preview=<token>`.
- Anon can no longer read internal track review columns (migration 026).
- Redis: non-admin SET uses NX (no TTL reset); CSP report log capped.
- Cover uploads: raster images only (SVG blocked); upload proxy rejects
  oversize bodies before buffering.
- Auth: login/signup forward the Turnstile token; a confirmation-pending
  signup is no longer shown as signed in; deleted user gets 401.
- Player: guest -> signed-in resumes the full song at the same position;
  single-song next/prev no longer restarts.
- Sync: recent-search and playlist deletes write through (no
  resurrection); playlist sync reports partial failures.
- delete-account: checked deletes, sole-admin guard, submission and
  recent-search cleanup.
- Deploy: wrangler pinned to an exact version; rollback uses curl --fail.

- Full code review batch: account deletion no longer blocked by missing
  service_role SELECT (FK cascade, migration 027); mint cap race +
  >200/hr auto-flag (027); artist edits of approved/scheduled tracks go
  back to review, submitted_by cannot be forged (027); preview-token
  lifetime capped; covers bucket raster-only server-side.
- Song protection: in-flight signed URLs can no longer re-enter the cache
  after sign-out (generation counter); pinned fallback re-checks sign-in.
- Privacy: sign-out clears the previous user's likes/follows/playlists/
  recents (no cross-account merge); analytics sends origin+path only;
  Sentry breadcrumbs + transactions scrubbed.
- Auth: /reset-password opens only from a real recovery link; Turnstile
  token reset after each attempt; blocked Turnstile script fails open.
- Admin: "new" album/artist/playlist never overwrites an existing one;
  scheduled time saved as local (IST) -> UTC; CSV formula injection.
- ErrorBoundary key kept in sync; smoke test accepts CI provenance
  (deploys no longer roll themselves back); Cloudflare token scoped to
  deploy steps.

- Last batch: signed-in non-owners can no longer read track review
  columns (migration 029 + tracks_review_info RPC for admin/owner);
  get-audio-url refuses admin uploads that would overwrite another
  track's audio (409 slug_in_use); delete-account removes the user's
  Tigris submissions; CSP pins the production Supabase host; Tamil and
  Hindi strings for device-only settings; Privacy updated 10 Dec 2026.

- delete-account: deleteTigrisSubmissions is now called (it was defined
  but never invoked); legacy Supabase submission files are removed too,
  both before the auth user is deleted.
- Review follow-up: non-admins cannot take another track's old redirect
  slug (migration 030); admin, Submit Track and admin banners no longer
  show raw database error text; CSP img-src limited to self, data:,
  blob: and the project host; safe deploy order documented in
  docs/DEPLOY_ORDER_1.2.9.md (026 and 029 run AFTER the 1.2.9 deploy).

- Remaining items: search shows no stale results for a new query and
  clears instantly; unfollows can no longer come back after sign-in;
  future releases are hidden and get no audio (app + get-audio-url),
  record_play uses the IST date (migration 032); sitemap lists only
  public routes; lyrics highlight/language/timestamp fixes (app and
  redis-cache verify kept in sync); Privacy and Cookies now name every
  service actually used (Supabase, Cloudflare Pages + Turnstile,
  Sentry, PostHog EU, Upstash, Tigris) and the session-storage keys;
  footer no longer hidden under the bottom bars; Tamil nav labels wrap;
  fans' no-result searches stored server-side for the admin (migration
  031); Royalties explains what is counted.

- Guest preview clips: the admin's browser cuts the first 5 s of an
  uploaded MP3 at frame level (no re-encode) and uploads it to the
  preview location get-audio-url reads (new admin-only "preview" upload
  kind); a failed clip never blocks the track save and the editor says so.
- Site Settings and Song of the Day are now global (migration 034:
  public read, admin write, audited); device copy only as fallback.

## [1.2.8] - 2026-12-08

### Fixed

- Pages Function publish failure: the v1.2.7 deploy failed with
  `No such module "node:stream"` from the compiled functions
  worker because `wrangler.toml` declared no compatibility
  settings. Added `compatibility_date = "2026-12-08"` and
  `compatibility_flags = ["nodejs_compat"]` (Cloudflare Pages
  Wrangler configuration), regression-tested so they cannot be
  removed silently. Deploy must still run wrangler from the repo
  root so `./functions` is uploaded.

## [1.2.7] - 2026-12-08

### Fixed (P2 pending batch)

- Redis Home cache: non-admin SET now also verifies cover, coverOg,
  audio128 and audio320 against the published DB row (before, only
  slug + titles were checked, so arbitrary cover/audio URLs could be
  poisoned into the shared cache). Deploy the updated redis-cache
  Edge Function after merge.
- CSP reports: `/api/csp-report` is a real Cloudflare Pages Function
  (`functions/api/csp-report.js`, 204 + bounded log) instead of a
  404 placeholder. Deploy must run wrangler from the repo root so
  `./functions` is uploaded.
- Home tap targets under 44px fixed: account avatar 40→44px,
  track-card title link and streak Settings link get layout-neutral
  44px targets.
- publish-scheduled response now includes `remaining` (approved
  scheduled tracks still waiting; null if the count fails). Deploy
  the updated publish-scheduled Edge Function after merge.

## [1.2.6] - 2026-12-08

### Fixed

- Edge Function Deno tests (redis-cache, publish-scheduled,
  get-audio-url, delete-account) now run in CI (`deno` job in
  ci.yml) instead of never running.
- Mint limit: only successful mints count toward 60/hr and a
  same-track repeat within 60 s is deduped (migration 025
  `record_audio_mint`); failed/skip/prefetch attempts no longer
  cause 429 for real listeners. Apply migration 025 before
  deploying the updated get-audio-url function.

## [1.2.5] - 2026-12-08

### Fixed (P1 follow-up)

- Root cause of "no Turnstile on live signup" (1.2.4 verified live: no
  widget on sign-in or sign-up): the production build was made without
  `VITE_TURNSTILE_SITE_KEY`, and the app is intentionally fail-open without
  it. `deploy.yml` now runs `scripts/check-production-config.mjs` and refuses a
  build whose bundle lacks EXACTLY the Supabase URL and Turnstile site key
  declared in the deploy secrets, or that contains a Turnstile test key (no
  CLI path argument; 7 regression tests in `productionConfigCheck.test.js`).
  Manual deploys: `PREDEPLOY_PRODUCTION=1 bash scripts/pre-deploy-check.sh`.
  A hand-run `wrangler pages deploy` can still bypass it (see
  docs/signup-security.md); the check does not prove the key is valid in
  Cloudflare or that the Supabase dashboard enforces CAPTCHA.
- Still needs the owner: set the key in deploy secrets, redeploy, then enable
  CAPTCHA + Confirm email in the Supabase dashboard (docs/signup-security.md).

## [1.2.4] - 2026-12-07

### Fixed / hardened (P1 batch, no new features)

- Offline Pin export surface: pin cap lowered 50 -> 10 tracks (7-day TTL
  unchanged; signed-in + confirmed-email already enforced at mint). Docs
  corrected (signed URLs live 60 s, not 300 s).
- CI now applies every migration and runs every `supabase/tests/*.test.sql`
  against a throwaway Postgres 16 (`scripts/run-sql-tests.sh`, new `sql` job);
  a bad migration can no longer reach production untested.
- Deploy workflow (`deploy.yml`): manual, approval-gated (GitHub Environment
  `production`), smoke-tested, auto-rollback on a failed smoke test.
- Uptime/signup monitor (`monitor.yml`, every 15 min): live smoke test + public
  Auth settings check (email confirmation must stay ON) + Turnstile wired.
- Scheduled-publish workflow retries and asserts `ok:true`; failures email the
  owner.
- Backup restore drill script (`scripts/restore-drill.sh`) and log table;
  signup security / SMTP / Turnstile verification guide
  (`docs/signup-security.md`).
- Not proven from here: first run of deploy.yml, SMTP delivery, server-side
  CAPTCHA enforcement, a real ReviveDB restore (all listed as unverified).

## [1.2.3] - 2026-12-07

### Fixed (P0 batch)

- TEST tracks can no longer be published or scheduled (trigger, applies
  to admins too); migration 023 moves any already-public TEST track
  back to draft.
- Play counting is server-side: `record_play`/`record_plays` RPC
  (sign-in required, blocked users and future release date/time excluded,
  published tracks only, 120 s per-user/track dedupe, 500/day/user cap).
  Direct client INSERT on `play_events` revoked.
- Home cache (`redis-cache`) SET by a non-admin is verified against
  published tracks (slug + titles); forged feeds get 422.
- Scheduled releases publish unattended: `publish-scheduled` accepts a
  constant-time `x-cron-secret` (function secret `CRON_SECRET`), a
  5-minute GitHub Actions workflow calls it, and each cron publish is
  logged to `security_events` (migration 024).
- Needs manual apply of migrations 023-024 and the secrets listed in
  `.github/workflows/publish-scheduled.yml`; SQL test
  `supabase/tests/023_...` and Deno tests not yet run on a database.

## [1.2.2] - 2026-12-07

### Fixed

- Intermittent Malaiyoram first-click Loading stall/reset when
  switching tracks: the previous track is now paused and cleared
  immediately while the next signed URL mints, so its timeupdate
  cannot overwrite the new track or compete for media loading.
  Concurrent prefetch/click mints for the same track are deduped,
  and a transient `audio.play()` rejection retries once with a
  fresh signed URL before showing the failure notice. Pinned by
  regression tests.

## [1.2.1] - 2026-12-07

### Fixed

- Tigris signed playback uses the verified
  `nandha-music-audio.t3.tigrisfiles.io` host in the Edge signer,
  CSP, E2E mocks and contract tests. The v1.2.0
  `t3.storage.dev` host produced `SignatureDoesNotMatch` on live
  signed Range requests and broke playback; the exact-host contract
  now pins the working host with no wildcard. SigV4 canonical
  sorting also uses byte/codepoint order, not `localeCompare`
  (which ordered `response-*` before `X-Amz-*` and invalidated the
  signature), pinned by contract test.
- Sentry `Error: [object Object]` (NANDHA-MUSIC-4, cache
  `play_events` write): plain Supabase error objects are normalised
  to message plus validated code/status and scrubbed truncated
  details/hint; arbitrary fields are dropped. Expected guest
  play-flush auth rejection no longer reports to Sentry, while a
  signed-in auth rejection is preserved and reported. Pinned by
  regression tests.

## [1.2.0] - 2026-12-07

### Added

- Private Tigris audio path for full songs and pre-cut guest previews:
  guests can sign only the 5-second preview object (30-second URL),
  signed-in users sign the full song for 60 seconds after the existing
  email/blocked/rate-limit/mint-log checks, and Admin/artist uploads
  use exact-key signed PUTs with server role/size/type verification.
  Supabase remains database/login/covers and is only a migration
  fallback until `TIGRIS_AUDIO_MODE=required` is proven live. No
  permanent audio URL or Tigris secret is exposed to the client.
  Honest limit: a browser-visible signed URL can be copied until it
  expires and playable audio can be captured; download is not claimed
  impossible. Live object sync/secret/CORS/deploy proof remains a
  release gate, so this entry does not claim Tigris is live yet.

## [1.1.7] - 2026-12-06

### Fixed

- Search suggestions no longer 404 on no-result searches: the
  client reused the `search_tracks` params (including `p_folded`)
  for `search_suggestions(p_query, p_limit)`, and PostgREST
  resolves RPCs by named-argument set. Suggestions now send the
  exact signature, pinned to migration 014 by a contract test;
  the e2e mock rejects wrong params like PostgREST, so the
  console/network gate fails if this returns.
- Press Kit lazy images reserve explicit dimensions: the cover,
  logo and lockup now carry width + aspect-ratio (1:1, 1:1, 2:1),
  and every lazy-loaded image in the app must have width/height
  (contract-tested), so Chrome DevTools reports no lazy-image
  dimension issue and pages do not jump while images load.

## [1.1.6] - 2026-12-06

### Fixed

- Admin no longer crashes with “Something went wrong”: the service
  worker required the entry-CSS sentinel in every CSS chunk and
  rejected valid lazy Admin CSS. The sentinel is now scoped to
  `index-*.css`; lazy CSS needs a non-empty `text/css` body, caches
  moved to v5, and pre-deploy dispatches every built CSS asset
  through the service worker.
- Console issues found by Chrome DevTools MCP: every form field now
  has an id or name; guests no longer call the Redis write proxy and
  trigger an expected 401; the PWA install event is no longer
  deferred without a custom install UI; desktop content reserves
  cookie-banner height.

## [1.1.5] - 2026-12-06

### Added

- Deployment cross-check gate: every deployment now cross-checks
  the machine-readable `docs/deployment-cross-check.json` manifest
  (returning stale-cache phone, CSS applied, guest, signed-in,
  admin, console, version/build identity, headers,
  rollback/version record and known core gaps) in pre-deploy/CI.
  A missing/stale row, inventory drift, or a verified row without
  evidence and a regression test blocks the deploy, so old
  problems cannot repeat silently. Broken/unverified rows stay
  listed as known gaps, never PASS. Synthetic monitoring stays
  declined by owner decision and is not required.

## [1.1.4] - 2026-12-06

### Fixed

- Returning phone could load the app completely unstyled when a
  stale cache served empty/truncated CSS: React mounted, so the
  boot guard never fired. Boot now also verifies the stylesheet
  actually applied (CSS sentinel) and self-recovers once without
  clearing login or pinned audio; the service worker validates
  script/style bodies (app CSS must carry the sentinel), discards
  invalid cached assets, retries once bypassing cache, and shell
  caches moved to v4. Regression gate covers unstyled mount,
  empty/sentinel-less cached CSS and invalid-asset retry.

## [1.1.2] - 2026-12-06

### Fixed

- Deployment updates now reach an already-open tab: the app checks
  for a new service worker every 5 minutes and when the tab becomes
  visible, reloads exactly once when the new worker takes control
  (loop-guarded), and restores the same track at the saved position
  on next play. Login and queue are preserved.

## [1.1.1] - 2026-12-06

### Fixed

- Stale service-worker cache could leave returning phones on the
  “taking too long to load” screen after Reload. Boot now
  self-recovers once without clearing login or pinned audio;
  cached assets are revalidated and asset/navigation fetches time
  out instead of stalling forever. Regression gate covers corrupt
  cached JavaScript, stalled fetches and recovery-loop prevention.

## [1.1.0] - 2026-12-06

### Added

- Semantic version + version history for simple frontend
  maintenance: Settings shows `Version 1.1.0` with the build id
  below it, `version.json` carries `version`, and this changelog
  records what each version fixed.

## History before version numbers

These fixes shipped before semantic version numbers started, so no
version is invented for them. Newest first.

### 2026-12-06 — PR #57 — build `mxat9bc4-c140d64b`

- Fixed: console zero-error / zero-warning gate now covers every
  core Playwright spec; admin health probe no longer creates a
  console 401.

### 2026-12-06 — PR #56 — build `mxas39ua-38bbf8f8`

- Fixed: Playwright core suite runs with no skips; security tests
  added; player bar no longer covers track-row tap targets.

### 2026-12-05 — PR #55 — build `mxao7llq-2a7a0fd2`

- Fixed: forgot-password, reset-password, resend-confirmation and
  session-expired flows wired to real auth methods; sleep-timer
  crash removed.

### 2026-12-05 — PR #53 — build `mxanjuoe-384e06c3`

- Fixed: permanent regression gate added (zero-console fixture,
  grant/policy contract, release provenance); migration 022
  codified missing database grants and owner-artist draft access.

### 2026-12-05 — PR #52 — no deploy needed

- Fixed: signed-in playback 500 error codified in migration 021
  (service-role grants for profiles, audio mint log and security
  events) with SQL + CI regression tests.

## [Unreleased] - 2026-12-23

- OSV-Scanner v2.8.1, SBOM generation (Syft SPDX JSON + validator + artifact), and Knip 6.57.0 added as fail-closed Security Scan gates (PR #208). Fixed 16 OSV vulnerabilities via dependency overrides and 43 unused exports / 2 unused dependencies found by Knip. Contract test `osvSbomKnipContract.test.js`; docs in `docs/6docs/08-Gate-Rules.md`.
- SonarCloud quality gate: fixed 3 Major reliability bugs in src/lib/playSync.js (localStorage/window/navigator null guards) with null-globals regression tests; no code deleted.


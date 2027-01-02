# Gate Rules - all gates, one list

Created 19 Dec 2026 (v1.2.58, PR #150) at owner order. Source of truth is code:
workflows in `.github/workflows`, gate scripts in `scripts/`, E2E specs in `e2e/`,
contract tests beside the code, PRD matrix in `07-PRD-Gates.md`. No gate may be
skipped, bypassed, weakened or removed to get green. Merge only when required
PR checks are green. Deploy only through the Deploy production workflow.

## 1. PR required checks (all must pass; count from GitHub, never hardcode stale n/n)

1. CI `lint + tests + build + e2e` - lint 0 errors, unit/contract tests, build,
   bundle budgets, Playwright E2E (guest + listener + admin + full-cover projects).
2. SQL migrations + RLS checks.
3. Lighthouse mobile Slow 4G.
4. SonarCloud - quality gate incl. duplication on new code <= 3%, security rating.
5. CodeQL actions.
6. CodeQL javascript-typescript.
7. CodeQL python.
8. Code scanning results (CodeQL aggregate).
9. Edge function Deno tests (Supabase functions typecheck/test).
10. PR rules - 6-docs checklist, version/changelog/manifest consistency,
    feature-inventory mapping, permanent-gate contract.

Optional, NOT required: Security Scan (ZAP/ffuf/sqlmap). Re-enabled 21 Dec 2026,
targets preview only (`gate-preview.nandhamusic.pages.dev`), never production.

Weekly mutation gate (22 Dec 2026): `.github/workflows/mutation.yml` runs
Stryker (`stryker.config.mjs`, `npm run test:mutation`) every Monday 10:00 IST
+ manual dispatch, scoped to 10 critical pure-logic modules
(guestGate, adminGate, redisGuard, signedAudio, coverUrl, queueUtils,
playerUtils, playerHelpers, playlistOrder, userPlaylists). A survived mutant
means a test still passes when logic flips — the rework-loop cause. First
scoped run scored 52.57% (redisGuard 45.41%, signedAudio 48.11%); boundary
tests raised it to 82.80% total (redisGuard 78.57%, signedAudio 83.49%,
coverUrl 93.24%, guest/admin 100%; 597 killed, 111 survived, 13 no-coverage)
Full-list expansion 22 Dec 2026: expanded scope first scored 76.39%
(997 killed, 220 survived, 89 no-coverage; playerUtils 39.37%,
playerHelpers 63.97%, playlistOrder 73.68%, queueUtils 80.56%,
userPlaylists 86.08%); boundary tests (mutationBoundaries.test.js +
exact-edge additions) raised it to 86.25% (1126 killed, 3 timeout,
162 survived, 18 no-coverage; redisGuard 81.63%, signedAudio 85.85%,
coverUrl 93.24%, queueUtils 94.44%, playerUtils 90.55%,
playerHelpers 86.76%, playlistOrder 76.84%, userPlaylists 90.21%,
guest/admin 100%) and `thresholds.break: 85` is the enforced minimum.
Forced-failure proof: break=99 on coverUrl exits 1 (93.24 under 99).
Remaining 180 survived/no-coverage classified: StringLiteral 33
(log/error/skipped-reason text), Conditional/Logical/Equality 79
(mostly redundant-guard equivalents), Block/Object/Array/Boolean 34
(catch/default shapes), OptionalChaining 10, CallExpression 15
(report/sync side effects), Regex 4, Method/Arrow/Assignment 5.
Raise the floor as survivors are killed; never lower it to go green.
Weekly, not per-PR (run takes ~13 minutes). First manual workflow
run proof: UNVERIFIED until a green run URL exists.

## 2. Deploy production workflow gates, in order (all deploy-stop)

1. Record currently live deployment / rollback target.
2. Pre-deploy gate: lint + tests + build + budgets (`scripts/pre-deploy-check.sh`).
3. Refuse production build without Supabase URL + Turnstile site key.
4. Deploy preview for gates (Cloudflare Pages preview).
5. Wait preview assets propagate (`scripts/wait-preview-assets.mjs`): preview
   `/version.json` commit must equal deploy SHA and every hashed JS/CSS asset
   in index.html must return 200 (max 6 min, then fail). Added v1.2.56 after
   deploy run 50502866307 PageSpeed stale-JS 404.
6. SEO gate (`scripts/seo-gate.mjs`): public pages indexable. Only exemption:
   Cloudflare preview host (`*.nandhamusic.pages.dev`) platform
   `X-Robots-Tag: noindex`. Meta `noindex` fails everywhere; production host
   `nandhamusic.pages.dev` and custom domain `noindex` fail strict.
7. API gate (`scripts/api-status-gate.mjs`): all-API status where a route
   exists; signed-audio mint sends `<slug>.mp3`, never the track UUID
   (UUID is refused 403 `track_not_allowed`).
8. Click-to-play gate: playback starts, budget < 1.5s.
9. PageSpeed gate on preview (`lighthouserc.pagespeed.cjs`): best-practices
   = 1 strict; SEO = 1 strict on production host, on preview every SEO audit
   except platform `is-crawlable` asserted = 1.
10. E2E cover gate on preview (`playwright.cover.config.js`,
    `e2e/live-cover.spec.js`, 50 tests desktop+mobile): every route renders,
    console error/warning = 0 (only known third-party noise exempt: Turnstile
    console lines + PAT 401 on auth routes), CLS <= 0.05 per route, no
    horizontal overflow, images load, exactly one h1, CSP violations = 0,
    detail links present, search + player controls work.
11. Production environment approval in browser (owner rule: do not wait).
12. Deploy to Cloudflare Pages (production).
13. Smoke test live site.
14. Live playback check.
15. E2E cover gate on live site (same 50 tests).
16. Roll back if live smoke failed.

## 3. CI E2E specs (registered in Playwright configs, import `./gate.js`)

- `live-cover.spec.js` - deploy preview + live cover gate (above).
- `gaps-gate.spec.js` - deploy proof (`/version.json` semver + buildId),
  logo bare-N (`nandha-logo-192.png`, never lockup on dark), console 0/0,
  LCP budget < 4000ms.
- `mobile-390-ux.spec.js` - 390x844: no horizontal overflow on /, /search,
  /library, /settings; bottom-nav inside viewport, tap targets >= 40px,
  no clipped nav text.
- `visual.spec.js` - visual baselines 6 routes x 390/768/1440, maxDiffPixelRatio
  0.05. Baseline change only for intentional layout change, inspected.
- `a11y.spec.js` - axe, no serious/critical violations.
- `guest.spec.js`, `listener.spec.js`, `admin.spec.js`, `full-cover.spec.js`
  (signed-in/admin need E2E secrets; empty secret = exact blocker, never invent).
- `auth-hardening`, `monitoring`, `no-demo-data`, `permanent-gate`,
  `playlists`, `privacy`, `protection-gates`, `release-scheduling`,
  `search-server`, `security`, `offline`, `delete-account`,
  `redis-cache-auth`, `signed-playback` specs.
- Pause-during-buffering: unit regression
  `src/player/__tests__/playerPauseBuffering.test.js` (pending pause recorded
  while loading outside double-tap grace, applied on playing).

## 4. Unit / contract regression tests for gates

- `scripts/lib/seoGate.test.js` - preview noindex pass, production/custom/
  other-project noindex fail, meta noindex fail everywhere.
- `scripts/lib/apiGateMint.test.js` - mint payload `<slug>.mp3`, malformed slug refused.
- `scripts/lib/previewAssets.test.js` - asset parsing, stale version mismatch,
  SSRF host allowlist (https `*.nandhamusic.pages.dev` only).
- `src/lib/__tests__/clsReserves.test.js` - captcha hidden while site settings
  load + submit blocked, topbar/footer/discover CLS reserves present.
- `src/lib/__tests__/turnstileToggle.test.js` - CAPTCHA off hides widget;
  settings loading (undefined) hides widget, no flash.
- `src/lib/__tests__/posthog.test.js` - automated browsers (`navigator.webdriver`)
  never initialise PostHog (bot warning = console noise, events dropped anyway).
- `src/lib/__tests__/redisGuard.test.js` - automated browsers never report
  Redis failures to Sentry; real users still report (throttled, no token in event).
- `src/lib/__tests__/prdGatesContract.test.js`, `freeTierContract.test.js` -
  PRD gate matrix + free-tier contracts (see `07-PRD-Gates.md`).
- `architectureComponents`, `artistPage`, `coverGateContract`, `prRulesGate`,
  `adminHealth`, `clsReserves`, `middlewareScope`, `docVsLiveContract` -
  architecture wiring, artist loading, covers, gate-impact alert, admin health,
  CLS reserves, direct routes, doc-vs-live truth (21-22 Dec 2026).
- Version consistency: `package.json` = `package-lock.json` =
  `docs/deployment-cross-check.json` `updatedForVersion`, CHANGELOG entry exists.
- Feature inventory: every new spec/script mapped in
  `docs/feature-inventory-checklist.md` + deployment cross-check coverage.

## 5. Platform / quota rules

- `public/_routes.json`: only listed public/API routes invoke Functions.
  Scanner paths outside the include list stay static (no Function billing).
  Private app routes (/admin, /search, /library, /liked, /playlists, /profile,
  /settings, /submit, /forgot-password, /reset-password) are static SPA by
  design - no Function quota. `/mix/*` and `/playlist/*` are included so
  direct detail links work.
- Edge Function CORS: production origins + `https://*.nandhamusic.pages.dev`
  preview origins only. Functions are self-contained for dashboard paste
  deploy (no `_shared` import). Repo change alone does not deploy a function.
- Cloudflare free WAF/Bot Fight needs a zone; `pages.dev` is not a customer
  zone and no zone exists in the account, so no WAF rule is applied.
- Alerts route to `officialnandhamusic@gmail.com` (Sentry verified 19 Dec 2026).

## 6. One-time gate-vs-code audit (19 Dec 2026, PR #150)

113 checks: 99 PASS, 14 MISS before fix.
- 3 E2E specs not importing `./gate.js` (delete-account, redis-cache-auth,
  signed-playback) - fixed v1.2.58.
- 10 private routes not in `_routes.json` include - by design, see section 5.
- 1 deploy-step name expectation in the audit script - gate exists, name differed.
PRD PARTIAL/UNVERIFIED rows in `07-PRD-Gates.md` stay honest: no fake green.
Tamil lyrics SQL, Daily Mix content, Aarti validation (song optional),
free tier, PR72/no-new-features, signed-in/Redis/listener, admin/scheduled/HLS
are classified PASS / PARTIAL / UNVERIFIED there with evidence.

## 7. Live-verify proof required after every production deploy

Version/buildId/commit changed on `https://nandhamusic.pages.dev/version.json`;
headers (security, cache, no production noindex); literal console error 0 /
warning 0; click-to-play < 1.5s measured; play/pause/next/prev/card toggle;
search/nav/login/admin smoke; all-API status; PageSpeed/SEO + LCP; logo bare-N;
mobile 390 UX; Redis/Sentry status; gate table PASS/FAIL/UNVERIFIED with n/n;
explicit not-verified line. Never claim production-grade/zero-gap while any
gap (Sentry, CodeQL, LCP, admin, phone, ZAP, secrets) remains.

## 7. Anti-issue-loop chain (22 Dec 2026, owner order)

Standard chain added WITH existing tools (Actions/CodeQL/Dependabot/
Gitleaks/Stryker/Lighthouse/ZAP preview-only/Sonar/CODEOWNERS+R3/R4/
architecture/doc-vs-live/CLS gates kept, none duplicated):
issue form -> failing regression test first -> PR gates -> ruleset
required checks -> preview/live verify -> alert on silence/fallback ->
issue closes only after live proof.

- Intake GATE: `.github/ISSUE_TEMPLATE/regression.yml` + `bug.yml` +
  `config.yml` (blank issues off). Regression form requires buildId,
  first-fixed PR, recurrence count, steps, expected/actual, and which
  gate should have caught it; labels `regression`/`repeat`/
  `gate-missing` (labels must exist in repo settings or GitHub drops
  them silently — owner/browser step, UNVERIFIED until seen on a test
  issue).
- PR template GATE fields: root cause, regression test name,
  forced-failure proof, gate added/updated, `Fixes #N`, live proof.
- DB GATE: `supabase/tests/040_rls_anti_loop.test.sql` runs in the
  existing CI `sql` job (migration-from-empty on throwaway Postgres):
  every public table RLS-on, no permissive USING(true)/WITH CHECK(true)
  write policy for anon/authenticated/public, two-user IDOR read/delete
  proof on `liked_tracks`, anon sees zero rows. This is the
  Splinter/advisors-equivalent that needs no Supabase token in CI.
  Live two-account IDOR on the real project: UNVERIFIED (no safe test
  accounts used; do not claim).
- Workflow hardening GATE (contract subset): `antiLoopChain.test.js`
  fails if any action is unpinned (full SHA required), any workflow
  lacks `permissions:`/`timeout-minutes:`, or `pull_request_target`
  appears. Dependabot now covers `github-actions` so pins stay fresh.
  Full actionlint + zizmor + OpenSSF Scorecard need a NEW workflow
  file; GitHub App workflow push may 403, so that file is prepared
  outside the repo for the owner/browser step — UNVERIFIED, not added.
- Required-check names (ruleset must list exactly): `pr rules
  (regression test + docs updated)`, `lint + tests + build + e2e`,
  `sql migrations + RLS tests (throwaway Postgres)`, `edge function
  deno tests`, `lighthouse (mobile, Slow 4G)`. Ruleset enforcement
  itself (red PR merge-blocked, branch up-to-date, push protection)
  is a repo-settings proof — UNVERIFIED until a throwaway failing PR
  is seen merge-blocked.
- Live alerts: threshold logic in `src/lib/alertRules.js` (dead-man
  heartbeat >30 min or missing = alert; Redis fallback-served >0 =
  degraded alert; click-to-play p95 >1.5 s or too few samples =
  alert), guarded by `antiLoopChain.test.js`; monitor workflow keeps
  15-min heartbeat + failure webhook. External firing (PostHog/
  Sentry/Better Stack dashboard rules + forced-failure alert seen) =
  UNVERIFIED owner-side config. Returning-user pre-installed-SW
  post-deploy check = UNVERIFIED, not yet automated.

### Anti-loop system: 10 main loop issues, lock per issue (22 Dec 2026)

Owner order: "Anti loop system podu, dont miss any." Every main loop
issue has a named lock (gate and/or alert) and an honest proof status.
A row is only PASS with forced-failure or live proof; otherwise it
stays UNVERIFIED — never claim the loop is stopped without proof.
`antiLoopChain.test.js` fails if any row below is removed.

| # | Loop issue | Lock (gate / alert) | Proof status |
|---|---|---|---|
| 1 | Slow play | Deploy click-to-play gate <1.5s + `playP95Alert` p95>1.5s in `alertRules.js` | Gate PASS in deploy workflow; real-user p95 alert firing UNVERIFIED |
| 2 | Redis silent / fallback masking | Architecture gate + redisGuard boundary tests + `fallbackAlert` fallback-served = degraded | Logic PASS; live alert firing UNVERIFIED |
| 3 | Stale SW / merged != live | Update-banner hard refresh + post-deploy `version.json` commitSha verify | BuildId verify PASS per deploy; returning-user pre-installed-SW check UNVERIFIED |
| 4 | CLS / LCP banner jump | CLS budget 0.05 gate (`clsReserves.test.js`) + Lighthouse required check | PASS in CI |
| 5 | Signed URL expiry 403 | signedAudio boundary tests (JWT window, reuse cutoff, TTL fallback) | Unit PASS; pause-resume after expiry live UNVERIFIED |
| 6 | False empty state | Artist loading/error gate (PR #177) | Artist PASS; all-list forced-error audit UNVERIFIED |
| 7 | Weak tests | Weekly Stryker mutation gate, break floor in `stryker.config.mjs` | Scoped score PASS; first manual workflow run UNVERIFIED until green run URL |
| 8 | Doc drift | `docVsLiveContract.test.js` in CI | PASS in CI |
| 9 | Silent monitoring / cron | 15-min heartbeat + failure webhook + `heartbeatAlert` dead-man >30min | Logic PASS; external firing UNVERIFIED |
| 10 | RLS policy / IDOR | `040_rls_anti_loop.test.sql` in CI sql job (RLS-on, no permissive write, two-user IDOR) | CI PASS + forced-failure red proof PR #190; live two-account IDOR UNVERIFIED |

Common lock for all 10: regression issue form -> failing regression
test first -> PR with root cause + forced-failure proof -> 9 required
checks on up-to-date branch (red = merge blocked) -> deploy exact
commit -> live verify -> close issue only after live proof. Repeat =
`repeat` label + gate-missing review.

## Changelog

- 2026-12-22 (v1.2.70, unchanged): PR #193 blocker fix — PageSpeed a11y section-row focusable region, workflow hardening (zizmor 52->0), mutation gate Node 22, devDeps updates.

- 2026-12-22 (v1.2.68, unchanged): gap-fix gate `gapFixGate.test.js` — landmark/console chunk isolation, build-scoped edge cache, source maps, sitemap middleware headers, CSP exact Sentry host, axe cache/timeout. Forced-failure: gate RED 7/7 pre-fix.

- 2026-12-22 (CSP + gitleaks triage): verified exact Sentry ingest host `o4512536796069888.ingest.us.sentry.io` is pinned in `public/_headers` (no `*.ingest.*` wildcard) and triaged all 10 historical gitleaks findings (9 test fixtures + 1 `wrangler.toml:24` false positive) by exact SHA-pinned fingerprint in `.gitleaksignore`. Locked in `src/lib/__tests__/cspAndGitleaksGate.test.js`.

- 2026-12-22 (ZAP 10055 fix): removed deprecated `report-uri` directive from `public/_headers` CSP while keeping `Reporting-Endpoints: csp-endpoint` + `report-to csp-endpoint` (exact alert from ZAP `report_json.json` in run `51090923151`). Locked in `src/lib/__tests__/cspAndGitleaksGate.test.js`.

- 2026-12-22 (HLS onFatal fallback fix): `useAudioEngine.js` now passes `skipHls: true` in `onFatal` so signed-in playback falls back to the minted signed MP3 instead of re-entering `attachHls` (synthetic run `51115562581` showed `get-audio-url` 200 with `audio.src` = `'none'`). Locked in `src/player/__tests__/hlsFatalFallback.test.js`.

- 2026-12-22 (redis-cache HOME_KEY v2 drift fix): aligned `supabase/functions/redis-cache/index.ts` `HOME_KEY` (`nandha:nandha-cache-v2:home`) with `src/lib/redisGuard.js` `REDIS_PREFIX` to eliminate `403 key_not_allowed` seen in synthetic run `51123683638`. Locked in `src/lib/__tests__/redisHomeKeyContract.test.js`.

- 2026-12-22 (synthetic & deploy-live permanent locks): `src/lib/__tests__/syntheticEnvContract.test.js` locks all 4 secret env vars + `EXPECTED_COMMIT_SHA` in `synthetic.yml`, non-relaxed full-song assertions in `e2e/signed-playback.spec.js`, and `github.sha` live check in `deploy.yml`.
## OSV-Scanner + SBOM + Knip gates (23 Dec 2026, PR #208)

Free, no-card tools added to Security Scan (`.github/workflows/security-scan.yml`), each job `contents: read`, `timeout-minutes: 10`, actions pinned to full SHAs, no `continue-on-error`:

- OSV-Scanner v2.8.1 (Google, Apache-2.0): checksum-verified binary (`osv-scanner_SHA256SUMS`), `scan source --recursive --lockfile=package-lock.json .` — fails on any known vulnerability. First run found 16 vulns in 5 transitive packages; fixed with `overrides` in `package.json`, not ignores.
- SBOM (Anchore Syft via `anchore/sbom-action` v0.24.4, Apache-2.0): SPDX JSON `sbom.spdx.json`, validated by `scripts/validate-sbom.mjs` (SPDX version/license/ID/namespace/creationInfo, >=20 named+versioned packages, react + @supabase/supabase-js present), uploaded as artifact `sbom-spdx-json` (90 days, `if-no-files-found: error`).
- Knip 6.57.0 (ISC): `knip.json` exact entry/project; fails on unused files, dependencies, and exports. Only exact ignores: `jsr` (Deno jsr: specifier in Supabase functions) and `ffmpeg` binary (system tool in scripts). First run: 1 unused file, 2 unused deps (removed), 43 unused exports (unexported/removed).

Contract: `src/lib/__tests__/osvSbomKnipContract.test.js` locks all three jobs, pins, permissions, timeouts, and no broad Knip ignores. Local: `npm run knip`, `npm run sbom:validate`.
- Gate Advisor 64/64 (run 51177171693): every finding in docs/6docs/gate-advisor.md GA64-01..GA64-64 has an exact gate + proof in scripts/gate-advisor-64.contract.test.js; performance budgets are exact ratchets, workflow permissions stay job-level (S8264), editor-sections is documented, dead-code references must not be removed without updating the mapping.

- 2027-01-02 (PR #252 gate batch fix): Lighthouse CI job in `ci.yml` has no `needs: check`, so it runs on every PR and is never skipped when the check job fails (locked in `protectionGatesContract.test.js`). SQL tests 013/027/030 use pgTAP (`plan/is/ok/lives_ok/throws_ok/finish`); plain `postgres:16` CI has no pgTAP extension, so `supabase/tests/ci/00_supabase_shim.sql` provides a raising shim with the same signatures -- a failed assertion raises and fails psql, never silently passes. `yaml` is a direct devDependency (used by `deployPipelineContract.test.js`); version bumps must sync `package-lock.json` and `docs/deployment-cross-check.json` `updatedForVersion` in the same PR (Danger + pre-deploy gates).

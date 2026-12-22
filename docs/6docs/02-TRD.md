# 2. TRD — Nandha Music App

Version: v1.2.69 state · 23 Dec 2026

## Frozen architecture (permanent baseline, 28 Nov 2026)
No new infra/service without Sathiya's say-so. Free tier only.
- **Cloudflare Pages** — deploy via Wrangler ONLY (direct-upload script reverts `_headers`; fallback only). Immutable hashed JS/CSS; no-cache version.json/sw.js; SW precache must never list '/index.html' (Pages 404s it, atomic addAll kills install) — per-entry precache, caches v7, favicon.ico shipped (16 Dec 2026 fix); PostHog events: $pageview, track_played (at play start, once per track load — v1.2.34 fix; 30 s rule is DB play-count only), play_timing (slow>1500ms), api_error (status/code only), heartbeat_status (change/fail/sampled, incl. Redis), app_version super property; deploy-event via workflow + ReviveDB backup event are gaps (no secret/API route from app); CSP/HSTS/security headers live.
- **PostHog E2E monitoring (v1.2.33, 16 Dec 2026, PR #115)** — posthog-js slim SDK, consent-only lazy chunk (index chunk unchanged), pageviews/masked autocapture/web vitals/events/exceptions/logs, no session replay, no identify (anonymous, memory persistence, query strings stripped). Old fetch sender no longer sends PostHog events (no double-count). Deploy reuses VITE_ANALYTICS_KEY secret. Live verify 16 Dec 2026: $pageview/play_timing (806/808 ms)/heartbeat_status arrived; track_played missing root-caused to 30 s wiring, fixed v1.2.34. CI playback check median-of-3 mint->audio gate (catalog untimed setup) v1.2.34; PLAYBACK_GATE_ENFORCE=true after median PASS proof. Redis write 400 (coverSmall allowlist miss since v1.2.31) fixed v1.2.34 + api_error capture on write-proxy failure; Edge Function redeploy required.
- **PostHog + Site Settings wiring (v1.2.32, 16 Dec 2026)** — deploy workflow passes `VITE_ANALYTICS_*` secrets (was missing = PostHog silently off, admin "unknown"); production-config gate proves analytics in bundle; heartbeat `off` state honest. Site Settings announcement/Artist Pick render on Home, bio/press photos/contact on /epk.
- **Cover resize (v1.2.31, 16 Dec 2026)** — Cloudflare `/cdn-cgi/image` 404s on pages.dev (no zone) and Supabase transforms 403 on free plan (measured live; covers 144–155 KB @800px), so uploads store an 800px WebP (`-v2.webp`) + best-effort 400px sibling (`-v2-400.webp`); cards/rows use the sibling with onError fallback. Older covers unchanged until re-uploaded in admin. 21 Dec 2026: pre-v2 live covers got shipped 400px WebP variants (scripts/coverVariantsData.mjs, generated to /assets/covers/ at prebuild; 89.6 KB total) and cards/Home render coverSmall — PageSpeed image delivery was 384182 > 131072 once broken covers loaded again; thresholds unchanged.
- **Supabase** — Postgres + Auth + private audio bucket + public covers + Edge Functions `get-audio-url`, `redis-cache`, `delete-account`, `publish-scheduled`. RLS enforced server-side; admin via signed-in email allowlist.
- **Upstash Redis** — Home list ONLY, 600s TTL, 450K/mo guard, 80% storage cap, circuit breaker.
- **Tigris** — private audio storage (signed/short-lived access). APIC rule: strip embedded-cover tag (guard 100 KB) on uploads, lossless audio copy — tag size drives play speed.
- **Guest gate** — 5-sec preview, then sign-in for full song. Signed-URL 403 auto-refresh already exists in PlayerContext (once per track load) — do not rebuild.
- **HLS** — all 3 songs HLS-encoded, edge deployed; HLS_ENFORCE OFF pending signed-in segment proof + offline-pin decision.
- Frontend: React + Vite, plain JS, React Router, TanStack Query (per docs/architecture.md; stale-copy risk — verify versions from fresh main before quoting).
- Observability: Sentry + PostHog; SonarQube zero open issues gate. VM-proxy Sentry cert artifact reported separately, not an app issue unless proven on real browser.

## Edge routing / Pages Functions scope (v1.2.45, 18 Dec 2026)
- `public/_routes.json` scopes Function invocation to 25 rules only (v1.2.46 removed overlapping /artist/, Cloudflare 8000057): `/`, `/sitemap.xml`, static SEO pages (`/discover`, `/epk`, `/privacy`, `/terms`, `/cookies`, `/refund` + trailing-slash forms), `/track/*`, `/album/*`, `/artist/*`, aliases (`/artist`, `/signup`, `/press`, `/about` + slash forms) and `/api/csp-report`. NEVER re-add a catch-all include: with no _routes.json the default include /* invoked `functions/_middleware.js` for every static asset and unknown probe path (125,712 bot requests on 17 Dec 2026, Workers free-tier limit exceeded).
- Known app routes (search/library/liked/playlists/profile/submit/settings/login/forgot-password/reset-password/admin + admin/*, playlist/*, mix/*) serve the SPA shell statically via `public/_redirects` 200 rewrites; their noindex + shell-revalidate headers live in `public/_headers`. Unknown/probe paths serve static `public/404.html` (+ `404.css`, external for strict CSP) with a real 404 status. No Function invocation for static assets, app routes or probes.
- Middleware edge cache (Cache API): query-normalized key (bot cache-busting cannot force repeat DB subrequests), GET+HEAD, prerender `public, max-age=300, stale-while-revalidate=3600`, unknown detail slug 404 negative-cached 60s. Sitemap stays dynamic (14 URLs), share meta/JSON-LD/prerender unchanged. Regression gate: `middlewareScope.test.js`.

## Performance requirements
- Click-to-play < 1.5s live-measured every deploy (guest + signed-in); slow play = release blocker.
- Play counts buffered: prompt on count, 5-min backstop flush.
- Caching layers fail gracefully; Redis failure never blocks UI. - Home CLS: consent height publishes quantized to 8px with hysteresis (ignore <8px changes); announcement slot always reserves 80px; home skeleton mirrors all sections (panel min-height 2050px); topbar auth reserves 168px; metric-matched font fallbacks + Noto preloads. v1.2.63 additionally gives the Home lazy-route fallback that same panel reserve after mobile Slow-4G Lighthouse identified `footer.app-footer` entering at y=740px then shifting below the viewport (CLS 0.1008505467800729); the 0.08 assertion is unchanged and local reruns measured 0/0/0.

## Security requirements
Server-side enforcement, least privilege, strict validation, privacy-safe logs, signed/short-lived audio, rate limits, audit/monitoring, dependency/release controls, regression-gate proof. Secrets never in repo; publishable Supabase key is public-safe by design (RLS-gated).

## Deploy gates (every change)
Branch off fresh main (one branch at a time) → PR → CI/SQL/Lighthouse/Sonar green → merge → Wrangler deploy exact merge commit → live-verify (buildId changed via version.json, headers live, catalog/play/sign-in inner flow, all buttons E2E, click-to-play timing, DevTools console/network/Issues zero app issues) → version/changelog/tag → close/update tool issue same work. Pre-deploy-check run UNPIPED. Unique version/buildId/commit + changelog per deploy. GitHub approvals handled in browser within gates.

## Pending / unverified
Signed-in HLS proof, guest 401 source, aria-label gap, Android CI, phone notify/deep-link, backup restore proof. Not production-ready.

## Changelog
- 19 Dec 2026 (v1.2.63, issue #155): reserve the Home loading panel during lazy-route fallback to prevent the measured footer CLS; delayed-chunk E2E and mobile Slow-4G Lighthouse regression checks added.
- 20 Dec 2026 (v1.2.64, issue #155): auth loading reserves the signup form and configured Turnstile slot/status; Artist shares its detail-shaped skeleton across lazy and data loading. The cover gate reports source nodes and previous/current boxes for `/signup` and `/artist/nandha-music` at 320/390/1280px and enforces CLS <=0.05. Noise filtering is restricted to challenge-platform events on auth routes. Local mock E2E: CLS 0.000 for all six pairs; preview remains unverified because DNS did not resolve.
- 19 Dec 2026 (v1.2.52): API gate signed-audio mint sends `<slug>.mp3` not track UUID (deploy #26 403 fix, `apiGateMint.test.js`).
- 19 Dec 2026 (v1.2.51): SEO gate exempts only Cloudflare preview-host `X-Robots-Tag: noindex` (`*.nandhamusic.pages.dev`); meta noindex and production-host noindex still fail (`scripts/lib/seoGate.test.js`). Security Scan targets gate-preview only; `_routes.json` keeps scanner paths off Functions.
- 18 Dec 2026 (v1.2.46): routes overlap fix (25 rules) + deploy-stop preview gates: PageSpeed (Perf>=80, CLS<=0.05, LCP<=5.5s ratchet target 2.5s, FCP<=1.8s, TBT<=200ms, unused JS/cache/image budgets, SEO/A11y/BP=100), SEO/Search Console pre-submit gate, all-API read+write gate, click-to-play enforced, E2E full-cover strengthened. Gate fail = deploy stop.
- 18 Dec 2026 (v1.2.45): Pages Functions scope fix — _routes.json (26 SEO/detail/sitemap/alias/api rules), _redirects static app routes, _headers noindex, static 404.html/404.css, normalized edge cache key + HEAD + SWR + 60s negative cache. Root cause: missing _routes.json defaulted to include /* (125,712 bot requests 17 Dec, Workers limit). Gate: middlewareScope.test.js.
- 17 Dec 2026 (v1.2.40): smoke propagation window (12 attempts, 5s->10s->20s backoff, fresh shell per asset attempt, exact hashed-asset URL) after v1.2.39 smoke CSS 404 rollback; asset was in dist/, Pages propagation outlasted old 6x10 s window. Gate: smokePropagationContract.test.js.
- 16 Dec 2026 (v1.2.30): CI `pr rules` gate, post-deploy live playback check (alert-only), scheduled synthetic workflow; N+1 batch writes/reads in adminAlbums + userLibrary merge. No schema/architecture change.
- 16 Dec 2026: pack created from docs/architecture.md + frozen baseline, updated to v1.2.28.

---
**Maintenance rule (permanent, 16 Dec 2026): every change/deploy updates affected docs in the same work — version/date/changelog, no stale doc.**

- 16 Dec 2026 Redis heartbeat fix: bundled read token was invalid (401 WRONGPASS, silent Supabase fallback). Redis failure now Sentry-reported (throttled), smoke/monitor PING+home GET gate, production-config PING gate refuses wrong token deploy, admin heartbeat 60s per component with last-checked/stale. No new feature.


## Turnstile admin toggle (v1.2.38, 17 Dec 2026)
- `site_settings.turnstileEnabled` 1=active / 0=deactivate (default 1, admin-only write via RLS) controls the app-side widget on login/signup/forgot/resend. OFF = widget hidden, no `captchaToken` sent.
- Supabase Auth CAPTCHA enforcement (dashboard -> Authentication -> Attack Protection) is a SEPARATE switch, kept as-is by owner decision. Full disable = both OFF. App OFF + Supabase ON = sign-in rejected; admin UI warns with the exact step. No sync route.
- Audit: `settings.update` / entity `settings` (migration 039).


## Security injection gate (v1.2.41, 17 Dec 2026)
SQL parameterized (PostgREST/RPC), search ILIKE wildcard escape, React auto-escape + prerender esc/JSON-LD, PostgREST .or() interpolation allowlist gate, COOP/CORP headers. URL params React text render, no redirect param, javascript: URL gate.
- 17 Dec 2026 E2E cover before smoke fix (live v1.2.38): 44 route-load 200/404-correct, overflow 0, app console 0 (Turnstile PAT block login routes), mobile CLS home 0.0848 / epk 0.1149 pending v1.2.39 deploy, play 1276ms guest gate 5s correct.

## TypeScript strict checkJS (v1.2.43, 17 Dec 2026)
- Gradual JS bug-catch gate: `tsconfig.json` strict + checkJs + noEmit, explicit `files` allowlist (phase 1: 8 pure `src/lib` modules with JSDoc types). No `.ts` rewrite, no runtime/bundle change; typescript 5.9.3 is dev-only.
- Gate runs in `scripts/pre-deploy-check.sh` (CI lint+tests+build+e2e + deploy) and `npm run typecheck`. Grow allowlist file-by-file with JSDoc in same PR; removing a file to go green is forbidden (typecheckContract.test.js pins strict/checkJs/noEmit + minimum allowlist).
## Security scan CI (v1.2.42, 17 Dec 2026)
Free/open-source only, owner order: `.github/workflows/security-scan.yml` runs on PR/push/weekly (Mon 08:30 IST)/manual with read-only permissions and SHA-pinned actions. OWASP ZAP baseline + Nuclei scan preview only (`https://gate-preview.nandhamusic.pages.dev`, hardcoded, rate-limited, no input/variable target; never production); ZAP FAIL rules in `.zap/rules.tsv`, Nuclei medium+ gated on jsonl output (nuclei exits 0 on findings). Trivy fs gates HIGH/CRITICAL fixable dependency CVEs, Semgrep (p/security-audit, p/javascript, p/secrets, p/github-actions) gates ERROR severity, Gitleaks scans full history for secrets, k6 light load (3 VU, home + version.json) gates error-rate/p95/check thresholds; axe job runs existing e2e/a11y.spec.js, bundle-size job runs check:bundle-size, lychee checks own sitemap for broken links (fail on error); Katana crawls own site only (fqdn scope, depth 2, rate-limit 10, out-of-scope/sensitive-path gate), ffuf fuzzes a small sensitive-path list (rate 10, SPA-fallback baseline size filtered, json findings gate), SQLmap runs detection-only on the own search param (level/risk 1, 1 thread, delay 1, no dump/enumeration; Supabase PostgREST is third-party and never scanned); Dalfox scans own search param for XSS (workers 5, delay 100ms, timeout 10, verified/reflected PoC gate). UptimeRobot/Renovate declined by owner, not added. Contract: `securityScanWorkflowContract.test.js`. First green run + findings triage pending — not PASS by listing.

## UI/UX v1.2.44 (17 Dec 2026)
- Pre-paint consent reserve: CSS `--consent-banner-h` default 122px/84px + sync `public/consent-reserve.js`; ConsentBanner explicit 0px when hidden.
- TopBar live search on `/search` (300ms debounce `?q=` replace); server search 6s timeout.
- Regression: protectionGatesContract pre-paint/topbar/tap-target/alt tests.
## Nandha-level quality gates (v1.2.47, 18 Dec 2026)
- Architecture layer-violation lint: scripts/check-architecture.mjs (functions/src isolation, lib < components < pages, scripts standalone).
- API contract: docs/openapi.yaml + docs/api-contract-baseline.json; scripts/check-api-contract.mjs lints OpenAPI structure and fails on breaking-change diff (removed operation/required field).
- Coverage floor ratchet: lines/statements/functions >=20%, branches >=15% via pinned @vitest/coverage-v8@5.1.2 in CI/deploy; scripts/check-coverage-floor.mjs. Raise only.
- Race/shuffle: seeded shuffle vitest run in pre-deploy-check.sh.
- Zero-warning lint (oxlint --max-warnings 0) + type-check (tsc --noEmit) enforced in pre-deploy.
- Security automation: security-scan PR/push/weekly 13 jobs + CodeQL + Dependabot + secret scanning/push protection.
- Release automation: .github/workflows/release.yml tag vX.Y.Z -> GitHub Release, gated on package version + CHANGELOG section.
- All gates wired into scripts/pre-deploy-check.sh: gate fail = deploy stop, no skip.

- v1.2.53 (19 Dec 2026): PageSpeed preview SEO audits, preview-origin CORS, pause-during-buffering pending intent + test, mobile 390 UX E2E gate, gaps gate (deploy proof, logo bare-N, console 0/0, LCP budget).

- 19 Dec 2026 v1.2.54: deploy #28 cover-gate fix (PostHog webdriver guard + regression test, cover-gate async locator races, Turnstile Debug known-noise), PRD gate matrix merged.

- 19 Dec 2026 v1.2.55: deploy #29 cover fixes (_routes mix/playlist, Turnstile mount after settings, DetailLoading min-height CLS).

- 19 Dec 2026 v1.2.56: preview asset propagation wait gate before deploy-stop gates (version.json SHA + hashed assets 200), regression test previewAssets.test.js.

- 19 Dec 2026 v1.2.57: cover CLS reserves (main/Turnstile/detail skeleton) + search nav-link flow.

- 19 Dec 2026 v1.2.58: deploy #34 CLS source fix (captcha settings-loading hide, topbar/footer/discover reserves) + gate-rules audit. PR gates 10/10 on #149; deploy #34 cover 44/48 CLS fail, production skipped, live v1.2.44. Security Scan disabled by owner, preview-only.

- 20 Dec 2026 v1.2.66: footer hidden until initial data loads finish (deploy #41 footer CLS 0.2338); cover report diagnostics; removed unused .settings-seg CSS (CSS budget).
- 20 Dec 2026 v1.2.65: deploy #40 async CLS fix - delayed-mock CI CLS enforcement (<=0.05), layout reserves, captcha slot; Security Scan disabled preview-only.

- v1.2.67 (20 Dec 2026): deploy #43 CLS source fix (topbar selector, captcha slot, detail/discover reserves).

- v1.2.68 (20 Dec 2026): inline CLS reserves topbar/auth/captcha.

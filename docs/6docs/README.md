# Nandha Music — 6-Document Pack

Current state: **v1.2.71**. Live commit/build truth is `https://nandhamusic.pages.dev/version.json` — never copy a live SHA into this doc (it goes stale). SW caches v7. Pack stored in GitHub under `docs/6docs/`.

| # | Document | File |
|---|---|---|
| 0 | Code Rules (what is enforced) | [00-RULES.md](00-RULES.md) |
| 1 | PRD (Product Requirements) | [01-PRD.md](01-PRD.md) |
| 2 | TRD (Technical Requirements) | [02-TRD.md](02-TRD.md) |
| 3 | App Flow | [03-App-Flow.md](03-App-Flow.md) |
| 4 | Design Brief | [04-Design-Brief.md](04-Design-Brief.md) |
| 5 | Backend Schema (ERD) | [05-Backend-Schema-ERD.md](05-Backend-Schema-ERD.md) |
| 6 | Implementation Plan | [06-Implementation-Plan.md](06-Implementation-Plan.md) |
| 7 | PRD Gate Matrix (every PRD line → its gate) | [07-PRD-Gates.md](07-PRD-Gates.md) |

Sources: existing `docs/spec.md`, `docs/architecture.md`, `docs/design-direction.md`, Supabase migrations through 039 in this repo. Pending/unverified items are marked honestly in each doc. No invented features.

## PERMANENT RULE — 6 documents update with every change (Sathiya, 16 Dec 2026)

**Oru oru change-kum 6 documents update pannanum.** Every change/deploy must update the affected documents in the same work — version, date and changelog entry updated, no stale doc left behind. A change is not done if its docs are stale. Check all 6 docs each time; update the ones affected, and note "no change" for the rest in the changelog.


Architecture dhaan main (Sathiya, 16 Dec 2026): ella architecture component-um app-oda connect, ella flow-um irukanum, adha vachi dhaan development. Silent disconnect = FAIL, heartbeat visible. Rules: [DEVELOPMENT-RULES.md](DEVELOPMENT-RULES.md)

## Changelog
- **26 Dec 2026 — HLS first-fragment wait (synthetic run 51):** root cause: attachHls resolves only after first fragment buffers, but engine capped HLS try at 800ms, fell back to MP3, late attachMedia hijacked element and late destroy reset src (readyState=0, networkState=2, mint 200). Fix: wait 12s for first fragment before MP3 fallback; syntheticGate locks it. Other 6 documents checked — no PRD/flow/design/schema change. - **26 Dec 2026 — synthetic signed-playback stall (run #50 / 51951081191):** root cause: signed src + full duration but currentTime stayed 0 for 45s; the only resume gesture required paused=true, so an unpaused buffering stall (paused=false, play() pending) never retried and no safe state was logged, and HLS fatal fallback dropped autoplay intent when paused at 0. Fix: retry up to twice below the gate regardless of paused, bound resume clicks, log safe state only (paused/currentTime/duration/readyState/networkState/errorCode/srcKind), keep autoplay intent on HLS fatal at 0. Gate test locks it. Other 6 documents checked — no PRD/flow/design/schema change.
- **23 Dec 2026 — canplay resume:** player retries play on canplay; synthetic resume gesture clicks Play/Pause. Gate test locks both. No change to the other 6 documents.
- **23 Dec 2026 — synthetic duration NaN:** HLS duration can be NaN/Infinity in headless; signed-playback accepts non-finite duration with mint+past-gate proof. Gate test locks it. No change to the other 6 documents.
- **23 Dec 2026 — synthetic retry catch:** signed-playback retry catches play() AbortError and polls 45s so HLS can start. Gate test locks catch. No change to the other 6 documents.
- **23 Dec 2026 — SEO alias:** /tamil-christian-songs aliases to /discover (middleware + _routes) so the internal SEO link resolves instead of 404 blocking deploy. Gate test locks it. No change to the other 6 documents.
- **23 Dec 2026 — redis anonymous guard:** anonymous visitors never query profiles with id=undefined (400 console error broke PageSpeed best-practices gate on deploy #82). Gate test locks the guard. No change to the other 6 documents.
- **23 Dec 2026 ZAP 10027 bundle:** strip-bundle-comments generateBundle plugin strips preserved legal block comments and rewrites router regex; remaining 10027 is documented IGNORE in .zap/rules.tsv (false positive: regex slash sequences look like // comment, later query:this matches QUERY, no real comment) (legalComments none alone insufficient under Rolldown/Oxc) (last ZAP WARN). Gate: zapWarnZeroGate locks it. Other 6 docs checked - no PRD/flow/design/schema change. 
- **23 Dec 2026 — synthetic redis 403 / signed-playback retry (PR #214):** only admin calls the redis-cache write proxy; non-admin listeners no longer trigger a browser-logged 403 that breaks the synthetic zero-console gate. Signed-playback retry uses audio.play() instead of the toggle play button. No change to the other 6 documents.
- **23 Dec 2026 ZAP 10027 bundle:** esbuild legalComments none drops preserved bundle license comments (last ZAP WARN). Gate: zapWarnZeroGate locks it. Other 6 docs checked - no PRD/flow/design/schema change. 
- **23 Dec 2026 — ZAP WARN zero remaining:** CORP `same-origin` on all responses (90004), manifest `no-store` (10015), built shell strips JS/CSS comments (10027, boot-guard hash recomputed on stripped script), 10049 documented informational always-alert IGNORE in `.zap/rules.tsv` locked by `zapWarnZeroGate`. Other 6 documents checked — no PRD/flow/design/schema change.
- **23 Dec 2026 — ZAP WARN zero (PR #209):** dynamic HTML/XML/txt responses are `no-cache, no-store, must-revalidate` + `Pragma: no-cache` (10015/10049/10050), middleware deletes the Pages-default CORS wildcard and `_headers` pins ACAO (10098), sitemap XML sends CORP `same-origin` + COEP `require-corp` (90004), built shell strips HTML comments (10027). Gate: `zapWarnZeroGate` test. No ZAP IGNORE added. Other 6 documents checked — no PRD/flow/design/schema change.
- **22 Dec 2026 — weak-gate boundary tests + weekly Stryker mutation gate:** first scoped Stryker run scored 52.57% (redisGuard 45.41%, signedAudio 48.11%, coverUrl 75.68%, guest/admin 100%) — tests passed even when logic flipped. Boundary tests added for JWT live window (exp >now+60s, <now+2h exact), signed-URL TTL/reuse cutoff, drop/stale mint, Redis budget/circuit/half-open/report-dedupe/cache-expiry/write-proxy edges, cover extension/suffix edges. Rerun 82.80% total (597 killed, 111 survived, 13 no-coverage). Weekly `.github/workflows/mutation.yml` (Mon 10:00 IST + manual) enforces `thresholds.break: 80` in `stryker.config.mjs`; raise floor as survivors die, never lower. Other 6 documents checked — no PRD/flow/design/schema change.
- **22 Dec 2026 — deleted-code alert gate (R4):** `scripts/check-pr-rules.mjs` now reads the PR diff (numstat + name-status) and fails CI `pr rules` with R4 DELETED CODE ALERT when a PR deletes a whole code/test file, >=20 net lines from one code file, or >=50 net code lines total, unless the PR body carries a checked `Deleted code reviewed:` line naming what was removed and why the old behaviour is not needed / what replaces it. Docs and lockfiles exempt; small edits and line-for-line replacements do not trigger. PR template + 00-RULES rule 2c updated. Other 6 documents checked — no PRD/flow/design/schema change.
- **22 Dec 2026 — update-banner CLS:** banners moved to fixed `.banner-stack` overlay; in-flow banner pushed app down on async version check and broke CLS 0.05 gate. Budget unchanged, clsReserves regression test added. Other 6 documents checked — no PRD/flow/design/schema change.
- **22 Dec 2026 — doc-vs-live gate:** `docVsLiveContract` test added; stale version lines, logo tile wording, Edge Function list, security-scan target, ERD migration range, screen map, gate list and SW cache version corrected to match code/live. CAPTCHA untouched (owner hold).
- **21 Dec 2026 — PR #174/#175/#178:** gate-impact R3 alert, admin health/mini-player/track-form/update-banner fixes, full architecture component gate.

- **17 Dec 2026 — PR #133 (SEO indexing fix, Search Console audit):** `functions/_middleware.js` now always serves valid XML at `/sitemap.xml` (static-pages fallback when Supabase env/fetch fails, instead of falling through to `context.next()`); unknown/unreleased track/album/artist slugs return 404 instead of a 200 SPA shell; prerendered home and static pages link all public pages (`/discover`, `/epk`, `/privacy`, `/terms`, `/cookies`, `/refund`) via `publicNavLinks()` for Google discovery. Noindex unchanged — private app/admin routes only (`/search`, `/library`, `/profile`, `/login`, `/admin/*`, playlist/mix); no public page carries noindex. Regression test added in `src/lib/__tests__/seoSmallGaps.test.js`. Other 6 documents checked — no change (no PRD, flow, design, schema, or rules impact). Version: next release after merge (live version line above unchanged until deploy).

- **23 Dec 2026 — synthetic autoplay policy:** synthetic Chrome launches with --autoplay-policy=no-user-gesture-required; async mint expires click activation so headless audio stayed paused at 0 (run #38). Gate test locks it. No change to the other 6 documents.
- **21 Dec 2026 — PR #176 (live CLS + direct routes):** `_redirects` app-route rewrites destination `/index.html` → `/` (Cloudflare 308-redirected /index.html to Home, so /signup, /login, /search, /library, /settings, /admin direct loads landed Home; signup inherited Home CLS 0.052 and deploy 50823286709 rolled back). Artist-loading + EPK async section reserves. CSS raw budget 108,000 → 108,600 B. Regression tests middlewareScope + clsReserves. Other 6 documents checked — App Flow direct-route behaviour now matches doc; no PRD/schema/design change.
- **21 Dec 2026 — artist Top tracks 0-songs fix:** Artist page rendered header count + empty Top tracks when artists resolved before tracks/albums, and a tracks/albums error latched the false empty state. Now any list loading shows ArtistLoading; tracks/albums error (no cached data) shows retry. Regression test `src/pages/__tests__/artistPage.test.js`. Other 6 documents checked — no PRD/flow/design/schema change.

- **23 Dec 2026 — synthetic Chrome AAC:** synthetic uses system Chrome channel (headless-shell Chromium lacks AAC decode, currentTime stayed 0); gate test locks channel. No change to the other 6 documents.


- **23 Dec 2026 — synthetic Chrome AAC (PR #228):** synthetic uses system Chrome channel; headless-shell Chromium lacks AAC decode so HLS currentTime stayed 0. Gate test locks channel. No change to the other 6 documents.


- **26 Dec 2026 — SonarCloud reliability gate:** playSync null guards for localStorage/window/navigator changed from always-true strict null checks to Boolean guards; null-globals regression tests added (docs/test-cases.md PS-NULL-01/02). Other 6 documents checked — no PRD/flow/design/schema change.

# 6. Implementation Plan — Nandha Music

Version: v1.2.70 state · 23 Dec 2026

## Standing flow (every change, no exceptions)
1. Skill-first: find+read relevant skill, check fastest/best route, start only that route.
2. One branch at a time off fresh main. Write code — no conflicts, no bugs, no security issues; deep-review + security checklists before done.
3. Tests + build green (pre-deploy-check UNPIPED). Regression gate in repo/CI for every fix — permanent, maintained forever.
4. PR → CI/SQL/Lighthouse/Sonar green (Sonar zero open issues) → merge. GitHub approvals in browser, no waiting.
5. Deploy exact merge commit via Wrangler only.
6. Live-verify: buildId changed, headers live, E2E all buttons/places, click-to-play <1.5s guest + signed-in, pause/next/prev/card-toggle, DevTools console/network/Issues zero app issues, screenshots 390+1280 viewed.
7. Version/changelog/tag; close/update tool issue same work.
8. **Update affected 6 documents in the same work (see rule below).**
9. Report with proof + gap list. Never claim zero-gap/100%/production-ready without live evidence.

## Current backlog (pending, honest)
- [ ] Set E2E_LISTENER secrets + first green synthetic run (rule 12); scheduled Redis HIT runner (rule 13); set PLAYBACK_GATE_ENFORCE=true after a stable week
- [ ] Signed-in HLS/direct seg-*.ts proof; offline-pin decision before HLS_ENFORCE=true
- [ ] Guest 401 console source; card aria-label Play/Pause
- [ ] Alarm song-required decision (Sathiya)
- [ ] Visible back-to-top decision; tmp-rename-test cleanup; deploy-script local Wrangler bin
- [ ] Fresh APK + phone notification/deep-link; Android CI
- [ ] Confirmation-mail proof; backup-restore proof; scheduled-publish proof
- [ ] Google site name still "Cloudflare" (weekly crawl check, next 23 Dec 2026)
- [ ] 60-song catalog — blocked on song files
- ON HOLD: PR #72 new UI; no new features (issue-free existing app, target 8.5/10)

## PERMANENT RULE — 6 documents update every change (Sathiya, 16 Dec 2026)
Oru oru change/deploy-kum affected documents same work-la update pannanum — version/date/changelog oda. Stale document vida kudathu. Check all 6 docs each change; update affected ones, note "no change" for the rest. Change complete-nu solla munnadi docs updated-nu verify pannanum.

## Changelog
- 19 Dec 2026 (v1.2.63, issue #155): mobile Slow-4G Lighthouse attributed CLS 0.1008505467800729 to `footer.app-footer` moving from y=740px when the Home lazy-route fallback was replaced by the 2,050px Home loading shell. Give only the Home route fallback the same panel reserve; keep the 0.08 Lighthouse budget and add delayed-chunk E2E coverage. Updated local runs: 0 / 0 / 0 CLS. PRD and Backend Schema ERD: no scope/schema change.
- 20 Dec 2026 (v1.2.64, issue #155): use form-shaped auth loading and artist-shaped detail skeletons, reserve the 186px Turnstile slot/status, and add route-scoped Cloudflare challenge-noise tests. The cover gate logs CLS source nodes and before/after geometry at 320/390/1280px and enforces the unchanged 0.05 budget. Local mock measurements: CLS 0.000 and no shift entries on both routes at all widths; preview measurements are pending due to DNS resolution failure.
- 19 Dec 2026 (v1.2.52): API gate signed-audio mint sends `<slug>.mp3` not track UUID (deploy #26 403 fix, `apiGateMint.test.js`).
- 19 Dec 2026 (v1.2.51): SEO gate exempts only Cloudflare preview-host `X-Robots-Tag: noindex` (`*.nandhamusic.pages.dev`); meta noindex and production-host noindex still fail (`scripts/lib/seoGate.test.js`). Security Scan targets gate-preview only; `_routes.json` keeps scanner paths off Functions.
- 18 Dec 2026 (v1.2.45): middleware scope fix (MEASURE 125,712 bot requests 17 Dec + live sitemap 14 URLs -> IDENTIFY missing public/_routes.json default include /* -> FIX _routes.json 26 SEO rules + _redirects static app routes + _headers noindex + static 404.html/404.css + normalized edge cache key/HEAD/SWR/60s negative cache -> VERIFY CI + live home/song meta/sitemap/unknown 404/static/play -> GUARD middlewareScope.test.js). Affected docs updated: PRD, TRD, App Flow, this plan, architecture.md, feature-inventory-checklist.md. Design Brief: no UI system change (404 page reuses brand tokens, external CSS for strict CSP). Backend Schema ERD: no schema/RLS change.
- 16 Dec 2026 (v1.2.35): Lighthouse slow items — CSS 3->1 render-blocking, middleware Cache API 300s prerender, es2022 target, png cache 30d. Live Lighthouse re-measure after deploy.
- 16 Dec 2026 (v1.2.34): track_played at play start (was 30 s DB-count wiring, live verify missed it) + CI playback median gate. After merge+deploy: live PostHog track_played proof, set PLAYBACK_GATE_ENFORCE=true, tag v1.2.34.
- 16 Dec 2026 (v1.2.33): PR #115 PostHog wizard fixed (3 CI fails root-caused: console gate, inventory, pr-rules docs; Deno age-policy pin; bundle lazy slim). After merge+deploy: accept banner on live site, verify $pageview/track_played/log/exception in PostHog, tag v1.2.33. Other docs: TRD updated; PRD/App Flow/Design/ERD no change.
- 16 Dec 2026 (v1.2.32): PostHog deploy-env fix + Site Settings Home/EPK wiring. Owner step: add VITE_ANALYTICS_PROVIDER/URL/KEY production secrets, redeploy, verify admin "PostHog connected". Other docs: TRD updated; PRD/App Flow/Design/ERD no change.
- 16 Dec 2026 (v1.2.31): cover 400px upload-time variant (free resize route; Cloudflare/Supabase transforms proven unavailable free). Backfill: re-upload existing covers in admin. Other docs: TRD updated; PRD/App Flow/Design/ERD no change.
- 16 Dec 2026 (v1.2.30): PR #109 rebased onto v1.2.29 main; synthetic inventory rows added; N+1 batch fix with regression tests. Other 6 docs: no behaviour change (PRD/App Flow/Design/ERD unchanged; TRD gates note below).
- 16 Dec 2026 (v1.2.29): code rules + enforcing gates added (00-RULES.md, CI `pr rules`, live playback check alert-only).
- 16 Dec 2026: plan created (first single implementation-plan document); 6-doc rule added same day.

---
**Maintenance rule (permanent, 16 Dec 2026): every change/deploy updates affected docs in the same work — version/date/changelog, no stale doc.**

- 16 Dec 2026: Redis+monitoring heartbeat fix (see TRD). Pending: GitHub Environment secret token correction + deploy + live HIT verify; Better Stack Redis monitor.

## UI/UX v1.2.44 (17 Dec 2026)
- Consent CLS reserve, TopBar live search, 44px tap targets, meaningful alt; pre-deploy + CI + live CLS/search/alt/tap/console/play verify before complete.
- 18 Dec 2026 (v1.2.46): routes overlap fix (25 rules, Cloudflare 8000057) + deploy-stop preview gates (PageSpeed/SEO/Search Console/all-API/click-to-play enforced/E2E full-cover strengthened). Gate fail = deploy stop, no skip. Version: v1.2.46 state · 18 Dec 2026.
- 18 Dec 2026 (v1.2.47): Navidrome-level gates added — architecture layer lint, API contract OpenAPI + breaking-change diff, coverage floor ratchet, race/shuffle seeded run, zero-warning lint + type-check, security automation (existing PR/push/weekly), release automation tag-to-release. All in pre-deploy-check.sh; gate fail = deploy stop. Design Brief: no UI change. Backend Schema: no schema/RLS change.

- v1.2.53 (19 Dec 2026): PageSpeed preview SEO audits, preview-origin CORS, pause-during-buffering pending intent + test, mobile 390 UX E2E gate, gaps gate (deploy proof, logo bare-N, console 0/0, LCP budget).

- 19 Dec 2026 v1.2.54: deploy #28 cover-gate fix (PostHog webdriver guard + regression test, cover-gate async locator races, Turnstile Debug known-noise), PRD gate matrix merged.

- 19 Dec 2026 v1.2.55: deploy #29 cover fixes (_routes mix/playlist, Turnstile mount after settings, DetailLoading min-height CLS).

- 19 Dec 2026 v1.2.56: preview asset propagation wait gate before deploy-stop gates (version.json SHA + hashed assets 200), regression test previewAssets.test.js.

- 19 Dec 2026 v1.2.57: cover CLS reserves (main/Turnstile/detail skeleton) + search nav-link flow.

- 19 Dec 2026 v1.2.58: deploy #34 CLS source fix (captcha settings-loading hide, topbar/footer/discover reserves) + gate-rules audit. PR gates 10/10 on #149; deploy #34 cover 44/48 CLS fail, production skipped, live v1.2.44. Security Scan disabled by owner, preview-only.

- 20 Dec 2026 v1.2.65: deploy #40 async CLS fix - delayed-mock CI CLS enforcement (<=0.05), layout reserves, captcha slot; Security Scan disabled preview-only.

- v1.2.67 (20 Dec 2026): deploy #43 CLS source fix (topbar selector, captcha slot, detail/discover reserves).

- v1.2.70 (20 Dec 2026): inline CLS reserves topbar/auth/captcha.

- 21 Dec 2026: admin health unknown-flake fix (probe retry + ok never downgrades), miniplayer coverSmall eager, track-editor input contrast; +4 regression gate tests, 1386/1386 local.

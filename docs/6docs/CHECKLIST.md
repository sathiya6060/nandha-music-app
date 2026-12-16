# 6 Documents Checklist — Nandha Music

Rule (Sathiya, 16 Dec 2026): oru oru change-kum affected documents same work-la update pannanum. Existing-ku issue ilaama enhancement dhaan; documents read pani dhaan change pannanum.

## Main rule — no new features (Sathiya, 16 Dec 2026)
Ini new features vadam. Iruka application gap/bug/error ilaama functionality 100% work aaganum — adhu dhaan main.

## Regression — old working code break aga kudathu (Sathiya, repeated)
- [ ] Old-la work aana ella flow-um new-la work aagudha? (play/pause/next/prev/playlist/share/search/nav/cards/login/admin)
- [ ] Change touch panna area mattum ila, pakkathu area-vum E2E check aacha?
- [ ] Regression test/gate add aacha, adhe issue thirumba varaama?
- [ ] Live-la verify aacha, local mattum ilaama?
- [ ] Redis home cache HIT aagudha? (fallback load aana mattum ok ila — 16 Dec 2026 Redis 401 WRONGPASS, ivlo day theriyama poachu)

## Every change
- [ ] 6 documents read paniyacha (PRD, TRD, App Flow, Design Brief, Backend Schema ERD, Implementation Plan)?
- [ ] Change existing behaviour-a break panadha?
- [ ] Affected documents update aacha (version/date/changelog)?
- [ ] Stale document edhuvum ilaya?
- [ ] Secrets document-la ilaya?
- [ ] Diff check: intended files mattum dhaana?
- [ ] Tests/build/gates green-a (code change-na)?
- [ ] Live verify aacha (deploy-na click-to-play <1.5s, buttons E2E)?
- [ ] GitHub-la store aacha (PR merge verify)?

## 6 documents
- [ ] 01 PRD current-a?
- [ ] 02 TRD current-a?
- [ ] 03 App Flow current-a?
- [ ] 04 Design Brief current-a?
- [ ] 05 Backend Schema ERD current-a?
- [ ] 06 Implementation Plan current-a?

- [ ] Ella component heartbeat visible-a? (Pages/Supabase/Redis/Tigris/Edge/Auth/Sentry/PostHog/BetterStack) Silent disconnect = FAIL
## Console zero + all-API monitor proof — PERMANENT (Sathiya, 16 Dec 2026 20:23 IST)
Process gap: console-la eppovum error (SW/favicon 404, fonts.css/boot-guard.css 404,
redis-cache POST 400) — heartbeat ping/home-load check mattum panni, literal
console/Network status check pannama miss. Every deploy/change:
- [ ] Literal console check: error 0, warning 0 (browser-only intervention reason oda). Screenshot/proof illama console clean claim kudathu.
- [ ] All-API proof: docs/monitoring.md inventory-la iruka ovvoru API-yum (own Edge + service) actual call panni status code proof; read mattum illa, write path-um. Oru API miss aga kudathu.
- [ ] Monitor capture test: API fail aana api_error PostHog-la vandha live proof; event code add pannina mattum monitor complete illa.
- [ ] Built-asset gate: HTML/CSS/SW reference pandra ovvoru file-um build-la exist aaganum (scripts/check-built-css-sw.mjs shell-asset gate + smoke shell-assets live fetch), illana build/deploy fail.
- [ ] Fallback load = success illa: cache/API fail aagi fallback-la page load aanaalum FAIL dhaan, report pannanum.
- [ ] API contract test: client payload fields Edge allowlist-oda match (redisGuard.test.js field contract pola) — pudhu field, gate fail.
- [ ] Consent-accepted console-um zero-va? (guest clean mattum podhadhu — PostHog CSP eu-assets miss v1.2.36)
- [ ] CLS gate: Lighthouse cumulative-layout-shift budget (lighthouserc.cjs) pass-a? Live CLS >0.05 na FAIL (v1.2.37 loading-shell reserve; budget lighthouserc 0.08).
- [ ] Previous behaviour: >3s restart, <3s previous track, first-track repeat-off restart (playerHlsE2e.test.js).

## Full-cover matrix — 5 skill checklist (Sathiya, 16 Dec 2026)
Performance / observability / verify-gate / security / accessibility.
Ovvoru item pass/fail proof, sample check illa:
- [ ] Routes: home, search, library, playlists, profile, admin (guest + signed-in), mobile 390 + desktop — console/network literal capture
- [ ] Buttons: play/pause/next/prev/card-toggle/share/search/nav/login/admin ella section
- [ ] APIs: 11 inventory (docs/monitoring.md) call status + api_error capture test
- [ ] Admin: ella 11 section load + heartbeat ella component OK
- [ ] Accessibility: Lighthouse a11y >=0.95 gate; keyboard/focus/aria spot proof
- [ ] Security: CSP/headers live, secret bundle-la illa, signed audio expiry, RLS tests CI
- [ ] Mudiyadha item: exact reason + gap list, complete claim kudathu

## Protection gates all places (v1.2.39, 17 Dec 2026)
- [ ] Declare-gate: pudhu component/e2e spec/script/locale/Pages Function/route/migration/edge/workflow inventory-la declare panniya? Illana CI fail.
- [ ] Search live-type: type pannum podhu Enter illama result varudha? (protection-gates.spec)
- [ ] CLS: home + /press mobile <0.05 E2E, Lighthouse budget 0.08, consent height pre-paint.
- [ ] Img alt: ella JSX + rendered img alt iruka?

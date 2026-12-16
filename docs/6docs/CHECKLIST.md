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

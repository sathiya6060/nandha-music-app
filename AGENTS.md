# Nandha Music — repo rules (owner, 14 Dec 2026)

- E2E cross-check ALL buttons/places every change/deploy: play/pause/next/prev/playlist/share/search/nav/cards/login.
- Fast play is a release blocker: measure click-to-play live; budget <1.5 s warm, mint prefetch must stay.
- Permanent fix only: root cause, regression test/gate in repo CI, maintain forever; fixed issue must never return.
- Zero-gap target: list every remaining gap honestly (PASS/FAIL/PARTIAL/NOT TESTED with evidence); never claim done with hidden gaps.
- Skills checklist first, best route first, visual screenshot + measured boxes at 320/390/1280 for UI.
- Console zero errors/warnings; Sonar zero; CI 5/5 before merge; deploy exact merge, live verify version/build/commit.

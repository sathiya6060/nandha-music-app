# 00. Code Rules — Nandha Music (enforced, not just written)

Version: v1.2.43 · 17 Dec 2026 · Owner: Sathiya

Why this exists: a rule that lives only in a document gets skipped by the next
tool or person, and the same bug comes back (the "loop"). Every rule below
names what ENFORCES it. **GATE** = CI/deploy fails by itself. **MANUAL** = a
human/Claude must do it and say PASS/FAIL/UNVERIFIED; nothing blocks it yet.

| # | Rule | Enforced by | Status |
|---|---|---|---|
| 1 | A "fix" PR must add/change a regression test | `scripts/check-pr-rules.mjs` R1, CI job `pr rules` | GATE |
| 2 | Runtime code change (src, functions, supabase) must update a `docs/6docs/*.md` (version/date/changelog) | `scripts/check-pr-rules.mjs` R2, CI job `pr rules` | GATE |
| 3 | Lint, unit tests, build, bundle budget green | `scripts/pre-deploy-check.sh` in CI | GATE |
| 4 | Every guest/listener/admin flow works (play, pause, next, prev, playlist, share, search, nav, cards, login, admin) | Playwright E2E, mock backend, `no-skips` check | GATE (mock backend only) |
| 5 | Zero console/network/CSP errors in E2E | `e2e/gate.js` permanent gate | GATE |
| 6 | SQL migrations + RLS tests | CI job `sql` | GATE |
| 7 | Edge functions tested | CI job `edge function deno tests` | GATE |
| 8 | Sonar zero new issues, Lighthouse budget | CI jobs Sonar, Lighthouse | GATE |
| 9 | Every new file/table/workflow listed in the inventory + deployment manifest | `featureInventoryContract` + `deploymentCrossCheckContract` tests | GATE |
| 10 | Deploy only through `deploy.yml` (approval, smoke, rollback target) | `deploy.yml`; `version.json` commit must be on main | GATE for the workflow; MANUAL for "nobody runs wrangler by hand" |
| 11 | After deploy the REAL path works: catalog -> mint -> first audio bytes, under 1.5 s | `scripts/live-playback-check.mjs` in `deploy.yml` | **GATE, alert-only** until repo variable `PLAYBACK_GATE_ENFORCE=true` (then failure rolls back) |
| 12 | Signed-in playback works on the live site | `e2e/signed-playback.spec.js` via `.github/workflows/synthetic.yml` (6-hourly, listener secrets) | GATE (scheduled) / UNVERIFIED — secrets + first green run pending |
| 13 | Redis HIT verified for the catalog | `e2e/redis-cache-auth.spec.js` (live) | MANUAL / UNVERIFIED — no scheduled runner yet |
| 14 | 390 px + desktop screenshots, not DOM only | `e2e/visual.spec.js` baselines (shell pages only) | PARTIAL |
| 15 | Monitoring failure reaches Sentry / Better Stack / admin red alert | `monitor.yml`, `docs/monitoring.md` | PARTIAL (webhook secret is owner-side) |
| 16 | Secrets only in console/env, never chat/memory/repo | Sonar + secret hygiene tests; owner discipline | PARTIAL |
| 17 | Never say 100% / complete without proof; report PASS / FAIL / UNVERIFIED | `docs/6docs/CHECKLIST.md` + PR template | MANUAL |
| 18 | No new features until the existing app has zero known gaps | PR template checkbox | MANUAL |

## Rollout rule for new gates
A new live gate starts alert-only (red annotation, no rollback) for about a
week. Only after it is stable is enforcement switched on, so a flaky check
never reverts a good release.

## Process rules (stop the loop)
Written after the Dec 2026 "fix, redeploy, something else breaks" loop. Each names who/what enforces it.

| # | Rule | Enforced by |
|---|---|---|
| P1 | Start every branch from the latest `origin/main`; one open PR at a time per area; no PR stacked on an unmerged PR (stacked PRs caused the 036 migration clash and closed-base orphans) | MANUAL; add "Require branches to be up to date" in branch protection (owner, currently OFF) |
| P2 | Bug first becomes a failing test, then the fix; the PR says the test fails without the fix | R1 gate (a test must exist); "fails without fix" is MANUAL |
| P3 | A red scheduled/live workflow (synthetic, monitor) blocks the next deploy until fixed or explained | MANUAL (deploy.yml does not check yet) |
| P4 | After every deploy live `version.json` must equal the merged main commit; a drift check must exist | deploy smoke checks the new build; NO scheduled live==main drift check yet (gap G4) |
| P5 | New gates run alert-only for a week before they can roll back | MANUAL (see Rollout rule) |
| P6 | Anything from another tool or report is UNVERIFIED until reproduced here or on live | MANUAL |
| P7 | Before opening a PR fetch main and take the next free version AND migration number | MANUAL; version clash fails CI, migration clash does not |
| P8 | Owner-side settings (secrets, branch protection, Supabase/Cloudflare console) are listed with date in the gap register, never assumed done | this file |

## Gap register (verified 17 Dec 2026, main v1.2.41 + PR #129)
| # | Gap | Evidence | Status |
|---|---|---|---|
| G1 | Live signed-in synthetic (`synthetic.yml`) has NEVER passed | Actions: 3 runs, all failure (6 Dec x2, 16 Dec). Cause 1 (code): workflow did not pass VITE_SUPABASE_URL/ANON_KEY — fixed in v1.2.43. Cause 2 (owner): E2E_LISTENER_EMAIL/PASSWORD secrets are empty | FAIL until owner adds the 2 secrets and one run is green |
| G2 | Branch protection `strict: false`: a PR can merge without being up to date with main | GitHub API (required checks 6, admins enforced, force-push off, 0 reviews) | OWNER: tick "Require branches to be up to date" |
| G3 | All E2E run Chromium only: no WebKit (iOS Safari) or Firefox | playwright.config.js projects | OPEN: add a WebKit project for guest smoke + player-flow |
| G4 | No scheduled check that live == main (deploy is manual `workflow_dispatch`, so live can lag main unnoticed) | deploy.yml trigger; monitor.yml has no version compare | OPEN |
| G5 | No code-coverage measurement or threshold | no coverage config | OPEN |
| G6 | E2E gates use the mock backend; real Supabase/Redis/Tigris faults are only seen by monitor/synthetic | by design | Synthetic is G1 |
| G7 | Reported by the other tool, NOT reproduced here: home mobile CLS about 0.10 (target < 0.05), consent banner overlapping the Song-of-the-day button, admin 12 sections live (Turnstile block), phone play speed, Upstash token rotation, ReviveDB restore, 3 cover re-uploads | Muse report 17 Dec | UNVERIFIED |
| G8 | HLS segment path and track-change speed have no live gate | n/a | OPEN |

## Known holes (honest)
- Rules 4 and 5 run against a MOCK backend: they cannot see a real Supabase,
  Tigris or Redis failure. Rule 11 covers the playback path only; rule 12's
  scheduled runner exists but needs listener secrets + a first green run;
  rule 13 still needs a scheduled live runner (GitHub secrets: owner-side).
- The HLS segment path (`seg-*.ts`) and track-change speed are not covered by
  any live gate yet (FAIL/UNVERIFIED in the Implementation Plan).

## Changelog
- 17 Dec 2026 (v1.2.43): process rules P1-P8 and a verified gap register G1-G8 added; synthetic.yml env fix.
- 16 Dec 2026 (v1.2.30): rebased onto v1.2.29 main; scheduled synthetic workflow added (rule 12 runner, unverified); N+1 batch fix (admin album membership, sign-in library merge).
- 16 Dec 2026 (v1.2.29): rules table created; gates R1/R2 and the live playback check added.
- 16 Dec 2026 (v1.2.29): Sonar fixes in the new scripts (regex grouping, fixed git path/PATH, exact audio-host rebuild); playback budget now includes catalog time; R1 matches fix wording anywhere in the title.

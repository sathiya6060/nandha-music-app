# 00. Code Rules — Nandha Music (enforced, not just written)

Version: v1.2.74 · 2 Jan 2027 · Owner: Sathiya
Version: v1.2.52 · 20 Dec 2026 · Owner: Sathiya
Version: v1.2.30 · 21 Dec 2026 · Owner: Sathiya

Why this exists: a rule that lives only in a document gets skipped by the next
tool or person, and the same bug comes back (the "loop"). Every rule below
names what ENFORCES it. **GATE** = CI/deploy fails by itself. **MANUAL** = a
human/Claude must do it and say PASS/FAIL/UNVERIFIED; nothing blocks it yet.

| # | Rule | Enforced by | Status |
|---|---|---|---|
| 1 | A "fix" PR must add/change a regression test | `scripts/check-pr-rules.mjs` R1, CI job `pr rules` | GATE |
| 2 | Runtime code change (src, functions, supabase) must update a `docs/6docs/*.md` (version/date/changelog) | `scripts/check-pr-rules.mjs` R2, CI job `pr rules` | GATE |
| 2b | Gate-critical code (workflows, gate scripts, e2e specs, gate configs in `.github/CODEOWNERS`) must not change without a stated impact — checked `Gate impact reviewed:` line in the PR body | `scripts/check-pr-rules.mjs` R3, CI job `pr rules` | GATE |
| 2c | Old code must not be deleted silently — a PR deleting a whole code/test file, >=20 net lines from one code file, or >=50 net code lines total must state what was removed and why — checked `Deleted code reviewed:` line in the PR body (docs/lockfiles exempt) | `scripts/check-pr-rules.mjs` R4 DELETED CODE ALERT, CI job `pr rules` | GATE |
| 3 | Lint, unit tests, build, bundle budget green | `scripts/pre-deploy-check.sh` in CI | GATE |
| 4 | Every guest/listener/admin flow works (play, pause, next, prev, playlist, share, search, nav, cards, login, admin) | Playwright E2E, mock backend, `no-skips` check | GATE (mock backend only) |
| 4b | E2E COVER: every route x 390/1280, details, play/pause/next/prev, search, nav, console/network zero, CLS | `e2e/live-cover.spec.js` + `coverGateContract.test.js` | GATE: PR CI (mock), deploy-stop on preview, post-deploy on live (rollback) |
| 5 | Zero console/network/CSP errors in E2E | `e2e/gate.js` permanent gate | GATE |
| 6 | SQL migrations + RLS tests | CI job `sql` | GATE |
| 7 | Edge functions tested | CI job `edge function deno tests` | GATE |
| 8 | Sonar zero new issues, Lighthouse budget | CI jobs Sonar, Lighthouse | GATE |
| 9 | Every new file/table/workflow listed in the inventory + deployment manifest | `featureInventoryContract` + `deploymentCrossCheckContract` tests | GATE |
| 10 | Deploy only through `deploy.yml` (approval, smoke, rollback target) | `deploy.yml`; `version.json` commit must be on main | GATE for the workflow; MANUAL for "nobody runs wrangler by hand" |
| 11 | After deploy the REAL path works: catalog -> mint -> first audio bytes, under 1.5 s | `scripts/live-playback-check.mjs` in `deploy.yml` | **GATE, enforced** (v1.2.46) -- a failure rolls back unconditionally; no `playback-gate opt-in` variable exists |
| 12 | Signed-in playback works on the live site | `e2e/signed-playback.spec.js` via `.github/workflows/synthetic.yml` (6-hourly, listener secrets) | GATE (scheduled) / UNVERIFIED — secrets + first green run pending |
| 13 | Redis HIT verified for the catalog | `e2e/redis-cache-auth.spec.js` (live) | MANUAL / UNVERIFIED — no scheduled runner yet |
| 14 | 390 px + desktop screenshots, not DOM only | `e2e/visual.spec.js` baselines (shell pages only) | PARTIAL |
| 15 | Monitoring failure reaches Sentry / Better Stack / admin red alert | `monitor.yml`, `docs/monitoring.md` | PARTIAL (webhook secret is owner-side) |
| 16 | Secrets only in console/env, never chat/memory/repo | Sonar + secret hygiene tests; owner discipline | PARTIAL |
| 17 | Never say 100% / complete without proof; report PASS / FAIL / UNVERIFIED | `docs/6docs/CHECKLIST.md` + PR template | MANUAL |
| 18 | No new features until the existing app has zero known gaps | PR template checkbox | MANUAL |
| 19 | Repeat bug enters via regression issue form (buildId/recurrence/gate-missing required); PR carries root cause + regression test + forced-failure proof; issue closes only after live proof | `.github/ISSUE_TEMPLATE/regression.yml`, PR template anti-loop fields, `antiLoopChain.test.js` | GATE (form/template presence); MANUAL (closing discipline) |
| 20 | New public table without RLS, or permissive write policy, or cross-user row access must go red before merge | `supabase/tests/040_rls_anti_loop.test.sql` in CI `sql` job | GATE |
| 21 | Workflow actions stay SHA-pinned, least-privilege permissions, no `pull_request_target`; silence/fallback is degraded, never green | `antiLoopChain.test.js` + `src/lib/alertRules.js` thresholds | GATE (contract/thresholds); UNVERIFIED (external alert firing, ruleset enforcement) |

## Rollout rule for new gates
A new live gate starts alert-only (red annotation, no rollback) for about a
week. Only after it is stable is enforcement switched on, so a flaky check
never reverts a good release.

## Known holes (honest)
- Rules 4 and 5 run against a MOCK backend: they cannot see a real Supabase,
  Tigris or Redis failure. Rule 11 covers the playback path only; rule 12's
  scheduled runner exists but needs listener secrets + a first green run;
  rule 13 still needs a scheduled live runner (GitHub secrets: owner-side).
- The HLS segment path (`seg-*.ts`) and track-change speed are not covered by
  any live gate yet (FAIL/UNVERIFIED in the Implementation Plan).

## Changelog
- 2 Jan 2027 (v1.2.74): gate-rules fix batch -- royalties play-count forgery
  (seek/scrub-inflated plays now discounted to at most 1 real play per
  track+session run, guests included via an anon session bucket, see
  `royalties.forgery.test.js`); `reviewTrack()` approve path no longer
  silently proceeds when the Tigris audio move reports an error (see
  `reviewTrack.contract.test.js`); `deleteAccount()` now signs out and
  clears local device data on a successful deletion only, never on
  failure (see `deleteAccount.signout.contract.test.js`); added a
  structural regression test for `deploy.yml`'s rollback wiring (no real
  production deploy triggered, see `deployPipelineContract.test.js`);
  added missing pgTAP regression tests for migrations 013 (review guard +
  preview-token ownership), 027 (audio-mint rate race + submitted_by
  anti-forgery) and 030 (slug hijack guard), none of which had automated
  coverage before this PR.
- 20 Dec 2026 (v1.2.52): rule 11 corrected to match `deploy.yml` -- the live
  playback gate has been unconditionally enforced since v1.2.46
  (`continue-on-error: false`); the doc and a stale workflow comment still
  described a `playback-gate opt-in` opt-in that was never read anywhere in
  the workflow. See `prRulesGate.test.js` for the regression check.
- 22 Dec 2026: R4 DELETED CODE ALERT added (rule 2c) — PR diff deleting old code (whole code/test file, >=20 net lines in one code file, or >=50 net code lines total) fails CI `pr rules` unless the PR body carries a checked `Deleted code reviewed:` line naming what was removed and why; forced-failure proof PR closed unmerged.
- 19 Dec 2026 (v1.2.51): E2E cover gate wired into CI, deploy preview and live; route-coverage contract.
- 16 Dec 2026 (v1.2.30): rebased onto v1.2.29 main; scheduled synthetic workflow added (rule 12 runner, unverified); N+1 batch fix (admin album membership, sign-in library merge).
- 16 Dec 2026 (v1.2.29): rules table created; gates R1/R2 and the live playback check added.
- 16 Dec 2026 (v1.2.29): Sonar fixes in the new scripts (regex grouping, fixed git path/PATH, exact audio-host rebuild); playback budget now includes catalog time; R1 matches fix wording anywhere in the title.

- 2 Jan 2027: duplicate-code gate scoped to lines added in the PR (new code, matching Sonar) with Sonar 3% duplication limit enforced; shared-helper rule, no exclusions. Regression test: scripts/check-duplicate-code.test.js.


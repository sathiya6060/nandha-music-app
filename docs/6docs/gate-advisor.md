# Gate Advisor (Danger JS + reviewdog) — v1.2.69, 23 Dec 2026

A tool that reviews existing code and suggests what gate to add, plus
new-code PR gate suggestions. It does not replace any existing gate; it
inventories them first and only suggests what is missing.

## Terms / license / free / no-card (checked 23 Dec 2026, end to end)

| Tool | License | Cost / card | Account / secret | Pinned as |
|---|---|---|---|---|
| Danger JS (`danger/danger-js`) | MIT | Free, no card | None; built-in `GITHUB_TOKEN` only | `danger` 12.3.3 pinned devDependency, installed with `npm ci --ignore-scripts` |
| reviewdog (`reviewdog/reviewdog`) | MIT | Free, no card | None; built-in `GITHUB_TOKEN` only | `reviewdog/action-setup@d8a7baabd7f3e8544ee4dbde3ee41d0011c3a93f` (v1.5.0), `reviewdog_version: v0.21.3` |

Both were evaluated against the existing inventory (below); no better
free route was found — Danger gives one updating PR comment (no noisy
duplicates) and reviewdog gives inline check annotations from the same
findings, which is exactly the two surfaces needed.

## Existing gates inventoried (not duplicated)

From `package.json` scripts + `.github/workflows/*` on fresh `main`
(after PR #208 OSV/SBOM/Knip merged; PR #211 ZAP and the synthetic-
contracts work were left untouched — this branch adds only new files
plus version/changelog, so it cannot overwrite them):

- Dead code: knip. Security: CodeQL, gitleaks, OSV-Scanner, SBOM, ZAP,
  Semgrep/Trivy where present. Tests: vitest, Playwright, coverage
  floor, mutation, API contract, architecture. Docs: PR-rules R2
  (`scripts/check-pr-rules.mjs`). Workflow: actionlint/zizmor where
  present. Performance: Lighthouse, bundle budget, PageSpeed.
  Accessibility: axe where present.
- The scanner re-detects this inventory on every run
  (`GATE_INVENTORY` in `scripts/gate-advisor.cjs`) and prints
  "Existing gates detected" per category, so a suggestion is never a
  duplicate of a gate that already exists.

## 1) Existing full-code scan / report

```bash
npm run gate:advisor:scan   # node scripts/gate-advisor.cjs --scan
```

Findings are grouped by missing-gate type — dead code, security,
tests, docs, workflow, performance, accessibility — with exact files
and counts per group, plus the existing gates detected in each group.
In CI (`.github/workflows/gate-advisor.yml`, on push to `main`, weekly
schedule, and `workflow_dispatch`) the full report is written to the
run's step summary; the saved snapshot from the first `main` run is
`docs/6docs/gate-advisor-report.md`.

## 2) PR suggestion gate (new/changed code)

On every PR, `scripts/gate-advisor.cjs --pr` evaluates the changed
files; Danger JS (`dangerfile.cjs`) posts **one updating comment**
(re-runs edit it, never duplicate) and reviewdog posts inline check
annotations (`github-check` reporter, rdjsonl). Rules:

Fail (dangerous missing gate):

- `supabase/migrations/**` with no test/gate change in the PR.
- Security-sensitive runtime code (auth/payment/razorpay/upload/
  admin/security/RLS, edge functions) with no test/gate change.
- `package.json` changed without `package-lock.json`.
- Workflow without `timeout-minutes`, without top-level
  least-privilege `permissions`, or with an action not pinned to a
  full 40-char commit SHA.

Warn (suggestion only, never blocks):

- Runtime code changed with no test change in the PR.
- Runtime code changed with no `docs/6docs` change (PR-rules R2).
- `<img>` without `alt`, clickable `<div>` (accessibility gate).

Fork PRs: the core check still runs and can fail; Danger/reviewdog
commenting is skipped because fork tokens are read-only.

## 3) Contract tests + forced-failure proof

`scripts/gate-advisor.test.js` (vitest) covers every rule above.
Every run also executes the forced-failure proof in the core script:
remove the test/gate mapping for a migration → findings include a
`fail` (red); restore the mapping → zero fails (green). The proof
result is printed at the top of the Gate Advisor workflow log.

## 4) Workflow hardening

All actions pinned to full commit SHAs, least-privilege permissions
(`contents: read`, `pull-requests: write`, `checks: write` — no
`contents: write`), `timeout-minutes: 10`, per-PR concurrency with
cancel-in-progress. No secrets beyond the built-in `GITHUB_TOKEN`;
no seed, no CAPTCHA change.

## Gate rules

- A `fail` from Gate Advisor means: add the matching test/gate/docs
  mapping in the same PR, or split the dangerous change out.
- A `warn` is a suggestion; addressing it is encouraged, ignoring it
  needs no approval.
- Never silence the advisor by deleting good code or weakening a
  rule to make a PR green; change the rule here + in
  `scripts/gate-advisor.cjs` + its contract tests together.

## Gate Advisor 64/64 gates (run 51177171693)

All 64 findings from the 2026-12-23 scan are locked as exact gates (dead-code 4, security 12, tests 36, docs 1, workflow 1, performance 10, accessibility 0). No broad ignore and no duplicate gate: tests/security findings get the exact contract test in `scripts/gate-advisor-64.contract.test.js`; dead-code findings are retained code re-exported/referenced in production, locked by reference assertions (not deleted); the docs finding documents the `src/admin/editor-sections` feature area (editor-sections: Basic/Hook/Lyrics/Media steps) here; the workflow finding locks job-level permissions + timeouts + SHA-pinned actions on `.github/workflows/security-scan.yml` with no workflow-level permissions (Sonar S8264); performance findings get exact per-file line-budget ratchets (fail on any growth) plus the existing bundle budget. Forced-failure proof for every category/rule type is in the same contract test. Removing a mapping row, a reference, a budget, or reintroducing a dangerous pattern fails CI.

| ID | Category | Finding | Gate | Proof |
|---|---|---|---|---|
| GA64-01 | dead-code | `src/lib/admin/adminAlbums.js` | knip dead-code gate + exact re-export/reference contract (no deletion of retained code) | scripts/gate-advisor-64.contract.test.js GA64-01 |
| GA64-02 | dead-code | `src/lib/admin/adminArtists.js` | knip dead-code gate + exact re-export/reference contract (no deletion of retained code) | scripts/gate-advisor-64.contract.test.js GA64-02 |
| GA64-03 | dead-code | `src/lib/admin/adminPlaylists.js` | knip dead-code gate + exact re-export/reference contract (no deletion of retained code) | scripts/gate-advisor-64.contract.test.js GA64-03 |
| GA64-04 | dead-code | `src/lib/alertRules.js` | knip dead-code gate + exact re-export/reference contract (no deletion of retained code) | scripts/gate-advisor-64.contract.test.js GA64-04 |
| GA64-05 | security | `src/admin/FallbackBanner.jsx` | security contract test (no eval/Function/document.write/service-role/innerHTML assignment) | scripts/gate-advisor-64.contract.test.js GA64-05 |
| GA64-06 | security | `src/admin/LyricsAdmin.jsx` | security contract test (no eval/Function/document.write/service-role/innerHTML assignment) | scripts/gate-advisor-64.contract.test.js GA64-06 |
| GA64-07 | security | `src/admin/UsersAdmin.jsx` | security contract test (no eval/Function/document.write/service-role/innerHTML assignment) | scripts/gate-advisor-64.contract.test.js GA64-07 |
| GA64-08 | security | `src/admin/editor-sections/EditorBasicsStep.jsx` | security contract test (no eval/Function/document.write/service-role/innerHTML assignment) | scripts/gate-advisor-64.contract.test.js GA64-08 |
| GA64-09 | security | `src/admin/editor-sections/EditorHookStep.jsx` | security contract test (no eval/Function/document.write/service-role/innerHTML assignment) | scripts/gate-advisor-64.contract.test.js GA64-09 |
| GA64-10 | security | `src/admin/editor-sections/EditorLyricsStep.jsx` | security contract test (no eval/Function/document.write/service-role/innerHTML assignment) | scripts/gate-advisor-64.contract.test.js GA64-10 |
| GA64-11 | security | `src/admin/editor-sections/EditorMediaStep.jsx` | security contract test (no eval/Function/document.write/service-role/innerHTML assignment) | scripts/gate-advisor-64.contract.test.js GA64-11 |
| GA64-12 | security | `src/admin/editor-sections/EditorPublishStep.jsx` | security contract test (no eval/Function/document.write/service-role/innerHTML assignment) | scripts/gate-advisor-64.contract.test.js GA64-12 |
| GA64-13 | security | `src/admin/editor-sections/EditorStoryStep.jsx` | security contract test (no eval/Function/document.write/service-role/innerHTML assignment) | scripts/gate-advisor-64.contract.test.js GA64-13 |
| GA64-14 | security | `src/admin/lib/useToday.js` | security contract test (no eval/Function/document.write/service-role/innerHTML assignment) | scripts/gate-advisor-64.contract.test.js GA64-14 |
| GA64-15 | security | `src/lib/admin/adminDb.js` | security contract test (no eval/Function/document.write/service-role/innerHTML assignment) | scripts/gate-advisor-64.contract.test.js GA64-15 |
| GA64-16 | security | `src/lib/admin/adminResolve.js` | security contract test (no eval/Function/document.write/service-role/innerHTML assignment) | scripts/gate-advisor-64.contract.test.js GA64-16 |
| GA64-17 | tests | `src/admin/FallbackBanner.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-17 |
| GA64-18 | tests | `src/admin/LyricsAdmin.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-18 |
| GA64-19 | tests | `src/admin/ReviewQueue.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-19 |
| GA64-20 | tests | `src/admin/UsersAdmin.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-20 |
| GA64-21 | tests | `src/admin/editor-sections/EditorBasicsStep.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-21 |
| GA64-22 | tests | `src/admin/editor-sections/EditorHookStep.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-22 |
| GA64-23 | tests | `src/admin/editor-sections/EditorLyricsStep.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-23 |
| GA64-24 | tests | `src/admin/editor-sections/EditorMediaStep.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-24 |
| GA64-25 | tests | `src/admin/editor-sections/EditorPublishStep.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-25 |
| GA64-26 | tests | `src/admin/editor-sections/EditorStoryStep.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-26 |
| GA64-27 | tests | `src/admin/lib/useToday.js` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-27 |
| GA64-28 | tests | `src/components/LanguageSwitcher.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-28 |
| GA64-29 | tests | `src/components/PageEmptyState.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-29 |
| GA64-30 | tests | `src/components/Sidebar.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-30 |
| GA64-31 | tests | `src/lib/ToastProvider.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-31 |
| GA64-32 | tests | `src/lib/admin/adminAlbums.js` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-32 |
| GA64-33 | tests | `src/lib/admin/adminArtists.js` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-33 |
| GA64-34 | tests | `src/lib/admin/adminDb.js` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-34 |
| GA64-35 | tests | `src/lib/admin/adminPlaylists.js` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-35 |
| GA64-36 | tests | `src/lib/admin/adminResolve.js` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-36 |
| GA64-37 | tests | `src/lib/catalog/catalogIds.js` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-37 |
| GA64-38 | tests | `src/lib/libraryData.js` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-38 |
| GA64-39 | tests | `src/pages/NotFound.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-39 |
| GA64-40 | tests | `src/pages/SubmitTrack.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-40 |
| GA64-41 | tests | `src/pages/legal/LegalPage.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-41 |
| GA64-42 | tests | `src/pages/legal/Refund.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-42 |
| GA64-43 | tests | `src/pages/legal/Terms.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-43 |
| GA64-44 | tests | `src/player/PreviewBanner.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-44 |
| GA64-45 | tests | `src/player/QueuePanel.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-45 |
| GA64-46 | tests | `src/player/SleepTimerSheet.jsx` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-46 |
| GA64-47 | tests | `src/player/playerConstants.js` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-47 |
| GA64-48 | tests | `src/player/playerContext.js` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-48 |
| GA64-49 | tests | `src/player/useGuestPreview.js` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-49 |
| GA64-50 | tests | `src/player/useMediaSession.js` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-50 |
| GA64-51 | tests | `src/player/usePlayerQueue.js` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-51 |
| GA64-52 | tests | `src/player/useSleepTimer.js` | unit/contract test referencing the exact module basename | scripts/gate-advisor-64.contract.test.js GA64-52 |
| GA64-53 | docs | `src/admin/editor-sections` | docs/6docs entry naming the exact feature area | scripts/gate-advisor-64.contract.test.js GA64-53 |
| GA64-54 | workflow | `.github/workflows/security-scan.yml` | workflow permissions gate: every job has job-level permissions + timeout + SHA-pinned actions (no workflow-level read, Sonar S8264) | scripts/gate-advisor-64.contract.test.js GA64-54 |
| GA64-55 | performance | `src/admin/TrackEditor.jsx` | exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth) | scripts/gate-advisor-64.contract.test.js GA64-55 |
| GA64-56 | performance | `src/lib/admin/adminTracks.js` | exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth) | scripts/gate-advisor-64.contract.test.js GA64-56 |
| GA64-57 | performance | `src/lib/pwa.js` | exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth) | scripts/gate-advisor-64.contract.test.js GA64-57 |
| GA64-58 | performance | `src/lib/userLibrary.js` | exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth) | scripts/gate-advisor-64.contract.test.js GA64-58 |
| GA64-59 | performance | `src/locales/en.js` | exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth) | scripts/gate-advisor-64.contract.test.js GA64-59 |
| GA64-60 | performance | `src/locales/hi.js` | exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth) | scripts/gate-advisor-64.contract.test.js GA64-60 |
| GA64-61 | performance | `src/locales/ta.js` | exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth) | scripts/gate-advisor-64.contract.test.js GA64-61 |
| GA64-62 | performance | `src/pages/Home.jsx` | exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth) | scripts/gate-advisor-64.contract.test.js GA64-62 |
| GA64-63 | performance | `src/player/MobilePlayer.jsx` | exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth) | scripts/gate-advisor-64.contract.test.js GA64-63 |
| GA64-64 | performance | `src/player/PlayerContext.jsx` | exact per-file line-budget ratchet + existing bundle budget gate (fails on any growth) | scripts/gate-advisor-64.contract.test.js GA64-64 |


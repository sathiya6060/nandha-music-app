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

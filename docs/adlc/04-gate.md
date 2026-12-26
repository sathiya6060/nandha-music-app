# ADLC Gate

## Purpose
Nothing merges or deploys on hope: every required check is green
on the exact commit being merged/deployed.

## Merge gate
- All required PR checks pass (CI, PR rules, security, docs,
  built-asset/smoke where configured). Queued/expected is not green.
- PR template complete: gate impact and deleted-code lines checked
  with real text; anti-loop proof filled for fixes.
- No unresolved review threads; diff scope matches Spec.
- Source of truth: `docs/permanent-gate.md`, `docs/release-checklist.md`,
  branch protection required checks.

## Deploy gate
- Deploy the exact merge commit; record buildId/commit in the PR.
- Live verify after deploy: real user path (click-to-play, guest
  gate, signed playback), console errors = 0, API inventory healthy.
- Fallback/cache load counts as FAIL, never silent success.

## Exit criteria
Merge commit SHA + green check list + live proof are linked.
Any red gate stops the line; fix or rollback, never bypass.

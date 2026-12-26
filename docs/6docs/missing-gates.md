# Missing-gates audit (2026-12-23)

E2E check of required checks vs current gates. Required on `main` before this change: 9 (Sonar, lighthouse mobile, lint + typecheck + unit tests, edge function (deno check), sql migrations lint, pr rules, Analyze actions, Analyze javascript-typescript, Analyze python).

| Category | Current | Gap found | Action |
| --- | --- | --- | --- |
| Required checks | 9 required | Security/mutation/docs not required | Add new checks to branch protection after they pass on the PR |
| Security scan | `security-scan.yml` on PR (gitleaks, Trivy, npm audit, SBOM), CodeQL + Sonar required | Security Scan job itself not required | Make it required |
| Synthetic | `synthetic.yml` scheduled/manual; fix in flight in PR #228 | Not a PR gate | Coordinated, no conflict: untouched here; require only after #228 lands and it is PR-triggered |
| Console | Playwright e2e in required CI job | None | Guarded by gate inventory |
| API | API-contract + architecture scripts in pre-deploy/CI, deno + SQL required | None | Guarded by gate inventory |
| Visual | Playwright visual spec in required CI job | None | Guarded by gate inventory |
| Performance | Lighthouse mobile required | Desktop not gated | Noted; mobile remains the required budget gate |
| Accessibility | Axe e2e + Lighthouse a11y in required jobs | None | Guarded by gate inventory |
| Mutation | Stryker weekly/manual only | Not on PRs | Added `pull_request` trigger to `mutation.yml` |
| Docs | PR-rules docs check only | No broken-link check | Added `missing-gates.yml`: relative docs links must resolve |
| Architecture | `check-architecture.mjs` in CI | Could be silently unwired | Gate-inventory check fails if any category is removed/unwired |

New gate: `docs links + gate inventory` (`scripts/check-missing-gates.mjs`, unit-tested). No seed, CAPTCHA, or secrets involved.

Correction: mutation stays weekly-only by contract test (`mutationGate.test.js` forbids PR trigger); gate inventory guards its schedule instead.


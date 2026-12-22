# Gate Advisor - existing-code scan (saved snapshot, v1.2.69)

Generated: 2026-12-23T21:41:33.612Z on `main` (f117528, PR #213 merge).
Full report with exact files per finding (saved step summary):
https://github.com/sathiya6060/nandha-music-app/actions/runs/51177171693

Scanned files: 640 | Code files: 417 | Test files: 259 | Findings: 64

| Missing-gate group | Findings | Existing gates detected |
|---|---:|---|
| dead-code | 4 | knip |
| security | 12 | CodeQL, gitleaks, OSV-Scanner, SBOM, ZAP, Semgrep, Trivy |
| tests | 36 | vitest, playwright, coverage floor, mutation, API contract, architecture |
| docs | 1 | PR rules R2 (6docs) |
| workflow | 1 | actionlint, zizmor |
| performance | 10 | lighthouse, bundle budget, PageSpeed |
| accessibility | 0 | axe |

Top suggested gates from this scan: unit/e2e tests for the 36 unreferenced-by-test modules, security contract tests for the 12 security-sensitive files, bundle/split checks for the 10 large files, knip confirmation for the 4 possibly-dead modules. Exact files are listed per group in the full saved report linked above. Re-run any time: `npm run gate:advisor:scan` or the Gate Advisor workflow (workflow_dispatch / weekly / push to main). Rules: docs/6docs/gate-advisor.md.

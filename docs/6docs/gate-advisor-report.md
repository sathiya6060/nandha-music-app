# Gate Advisor - existing-code scan (saved snapshot, v1.2.70)

Before: 64 findings on `main` (f117528, PR #213 merge), run https://github.com/sathiya6060/nandha-music-app/actions/runs/51177171693
After: 0 findings with the 64/64 exact gates in `scripts/gate-advisor-64.contract.test.js` (mapping GA64-01..GA64-64 in `docs/6docs/gate-advisor.md`).
Re-run any time: `npm run gate:advisor:scan` or the Gate Advisor workflow. Rules: docs/6docs/gate-advisor.md.

| Missing-gate group | Before | After | Gate |
|---|---:|---:|---|
| dead-code | 4 | 0 | knip + exact re-export/reference contract |
| security | 12 | 0 | security contract test per exact file |
| tests | 36 | 0 | unit/contract test per exact module |
| docs | 1 | 0 | editor-sections documented in 6docs |
| workflow | 1 | 0 | job-level permissions + timeout + SHA pins (S8264) |
| performance | 10 | 0 | exact per-file line-budget ratchet + bundle budget |
| accessibility | 0 | 0 | axe |

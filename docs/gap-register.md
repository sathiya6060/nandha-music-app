# Gap Register — v1.2.50 (18 Dec 2026)

Full audit: lint / CI / API / E2E / SEO / console / all-API / PageSpeed /
Search Console / tools / documents. Gate fail = deploy stop, no skip.
"Empty" is claimed only with proof in the Evidence column; open items stay
listed until their proof exists.

| Area | Gate | Status | Evidence |
|---|---|---|---|
| Lint | oxlint zero-warning + tsc type-check | PASS gate | pre-deploy-check.sh; package lint --max-warnings 0 (v1.2.47) |
| Lint | architecture layer violation | ADDED v1.2.47 | scripts/check-architecture.mjs in pre-deploy |
| CI | PR checks 23/23 | PASS 18 Dec | PR #137 checks 23/23, CI #513, Security #66 |
| CI | coverage floor | ADDED v1.2.47 | scripts/check-coverage-floor.mjs ratchet 70/67/64/60 (v1.2.49; actual 73.76/70.86/67.86/63.65), pinned coverage-v8@5.1.2 |
| CI | race/shuffle | ADDED v1.2.47 | seeded shuffle vitest run in pre-deploy |
| API | contract OpenAPI + breaking diff | ADDED v1.2.47 | docs/openapi.yaml, docs/api-contract-baseline.json, scripts/check-api-contract.mjs |
| API | all-API read+write status | PASS gate | scripts/api-status-gate.mjs in deploy preview gates |
| E2E | full-cover mobile 390 + desktop, console zero, click-to-play <1.5s | PASS gate | e2e/full-cover.spec.js + e2e/gate.js in CI |
| E2E | detail routes (track/album/artist/playlist/mix) discovered from Home links, asserted on preview + live | ADDED v1.2.51 | e2e/live-cover.spec.js; admin-edit real-slug still OPEN |
| E2E | cover gate on preview (deploy-stop) + live (rollback) + route-coverage contract | ADDED v1.2.51, first real run pending deploy | deploy.yml, coverGateContract.test.js |
| SEO | title/meta/canonical/sitemap 14/robots/schema/favicon square/noindex/404 | PASS gate | scripts/seo-gate.mjs; preview-host fixes 18 Dec |
| SEO | SEO/A11y/Best Practices = 100 | PASS gate | lighthouserc.pagespeed.cjs minScore 1 exact |
| Console | 0 errors 0 warnings | PASS gate | e2e/gate.js console-zero on core specs |
| PageSpeed | Perf>=80 CLS<=0.05 LCP<=5.5s FCP<=1.8s TBT<=200ms unused/cache/image budgets | PASS gate | lighthouserc.pagespeed.cjs deploy-stop on preview |
| Search Console | sitemap valid 14 + fetch, robots, canonical, schema WebSite name, favicon, noindex private, 404, internal links, HTTPS, mobile viewport, indexable/excluded lists | PASS gate | scripts/seo-gate.mjs pre-submit section |
| Tools | CodeQL | ACTIVE, 9 open High alerts | Security tab 18 Dec; alerts since 16 Dec |
| Tools | Dependabot | ACTIVE, 0 open | checked 18 Dec, 2 closed |
| Tools | secret scanning + push protection | ACTIVE, 0 alerts | Settings 18 Dec |
| Tools | branch protection main | ACTIVE | Settings/Branches 18 Dec |
| Tools | Sonar | PASS QG, 0 new issues | PR #137 analysis 18 Dec |
| Tools | ZAP/Nuclei/Trivy/Semgrep/Gitleaks/k6/axe | PASS 13/13 jobs | Security Scan #51 18 Dec 12:08 IST |
| Tools | Sentry | ACTIVE, 13 unresolved, last event 12h ago | live check 18 Dec |
| Tools | PostHog | ACTIVE EU, events last 21h ago | live check 18 Dec |
| Tools | Better Stack | ACTIVE 4/4 monitors up 14d+ | live check 18 Dec |
| Tools | Supabase | HEALTHY 100% success 60m | live check 18 Dec |
| Tools | Upstash Redis | ACTIVE 470 commands/month | live check 18 Dec |
| Tools | Cloudflare | ACTIVE 1,134/100,000 requests today UTC 19 Dec (reset midnight UTC); last-24h production Functions 91,915 — old live middleware still billing until v1.2.51 deploys | live check 18 Dec |
| Documents | 6 docs + architecture/checklists read; affected updated version/date/changelog | PASS | TRD, Plan, architecture, inventory, cross-check, CHANGELOG per release |
| Release | tag-to-release automation | ADDED v1.2.47 | .github/workflows/release.yml; first tag pending |
| Deploy | middleware scope v1.2.46 production | OPEN | deploy #22 stopped by SEO preview gate (deploy-stop proof); gate fixed in v1.2.51 (preview-host X-Robots exemption + regression test), redeploy pending |
| Domain | nandhamusic.com DNS in this browser | OPEN not-verified | pages.dev verified; custom domain did not resolve here |

## Open gaps (not empty until proof)
1. CodeQL 9 open High alerts on main.
2. Sentry 13 unresolved issues.
3. E2E real-slug detail/playlist/mix/admin-edit assertions.
4. Coverage floor is a low ratchet (20/15); raise as coverage grows.
5. Release automation first tag not yet exercised.
6. Production redeploy after SEO preview-gate fix + live verify.
7. Custom domain DNS not verified in this browser.

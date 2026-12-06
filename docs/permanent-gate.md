# Nandha Music — Permanent Regression Gate

Ordered 5 Dec 2026 after the signed-in playback outage: once an
issue is fixed it must not return, and enhancements must ship without
application errors. No tool guarantees zero errors; this gate makes
the known failure classes fail **before** merge/deploy instead of
reaching listeners.

## The gate (every PR + push to main)

CI job `lint + tests + build + e2e` (`.github/workflows/ci.yml`)
must be green. It runs:

1. **Unit + contract tests** (`bash scripts/pre-deploy-check.sh`,
   unpiped): oxlint, Vitest, production build, bundle budget.
   - `grantPolicyContract.test.js` replays every migration
     GRANT/REVOKE and asserts the full Edge Function + client
     table/RPC/storage access matrix. Code touching a table/RPC
     outside the matrix fails until its contract row + migration
     grant exist. This is the exact class that broke playback:
     RLS bypass does not remove table-privilege requirements.
   - `permanentGateContract.test.js` fails if any `e2e/*.spec.js`
     matches no Playwright project (silent non-discovery), if the
     core guest gate gains a skip, or if the zero-error fixture
     gains an allowlist.
   - `releaseProvenance.test.js` pins commit-SHA resolution.
   - `versionHistoryContract.test.js` pins package.json,
     package-lock.json, CHANGELOG.md latest entry, generated
     version.json, and Settings version display to one semantic
     version.
2. **Playwright E2E** (`npm run test:e2e`): every spec is mapped to
   guest/listener/admin projects. `permanent-gate.spec.js` never
   skips — unconfigured CI asserts honest error states, a configured
   backend asserts loaded states.
3. **Zero-console/network gate** (`e2e/gate.js`): console
   error/warning (exact text + source location, so a cookie warning
   names its document/iframe), pageerror, failed request, HTTP
   >= 400, and CSP violations all fail the test. No allowlist.
   **Rule (6 Dec 2026): console zero error, zero warning — always.**
   Every core spec imports `test` from `./gate.js` (contract-tested
   in `permanentGateContract.test.js`); importing `mock-backend.js`
   directly bypasses the gate and fails that contract. The only
   exception is the credentialed synthetic config (deliberate live
   4xx probes). App code sets no cookies and calls no `console.*`;
   Turnstile loads lazily only on auth pages and only when
   `VITE_TURNSTILE_SITE_KEY` is set (unset in production today, so
   no Turnstile script/iframe/cookie exists live). If a third-party
   embed ever warns, fix or remove the embed — never allowlist it.
4. **Release provenance**: `version.json` carries `version`
   (semantic version from package.json), `buildId`,
   `commitSha`, `release` (`nandha-music@<commitSha>`), `dirty`,
   `commitSource`. CI passes the PR head / main SHA explicitly;
   local git builds resolve HEAD + dirty flag; archive builds must
   set `NANDHA_COMMIT_SHA=<full sha>` (fetch the SHA first, then the
   archive for that SHA — never race a moving `main.zip`). Sentry
   runtime release and source-map release use the same string.
   Post-deploy proof: live `/version.json` commitSha equals the
   merged main head and buildId changed.

5. **OpenCodeReview senior review**
   (`.github/workflows/open-code-review.yml`): same-repository PRs
   only, pinned official Alibaba action/CLI, project rules in
   `.opencodereview/rule.json`, token cap, and fail-closed missing
   provider configuration. Setup and free-provider limits are in
   `docs/open-code-review.md`. Sonar quality rules do not replace
   this logic/journey review.

Branch protection must require the CI `check` job (and Sonar) for
merge; if that required-check setting is absent, a red gate is only
advisory — the repo owner must enable it in GitHub Settings →
Branches. The gate code cannot set that itself.

## Live synthetic (signed-in playback)

`.github/workflows/synthetic.yml` runs every 6 hours + on manual
dispatch against https://nandhamusic.pages.dev with
`playwright.synthetic.config.js` (trace/video/screenshot off,
retries 0). It signs in with a dedicated listener test account,
asserts live version provenance, proves `get-audio-url` mints 200,
no guest preview clip is used, duration is the full song, and
playback passes the 5-second guest gate with zero console/page
errors. Credentials/signed URLs are never logged.

Owner setup required once:

1. Create a dedicated plain-listener test account in production
   Supabase Auth (auto-confirm; no `user_roles` row; never the
   admin account).
2. Add GitHub repo secrets `E2E_LISTENER_EMAIL` and
   `E2E_LISTENER_PASSWORD`. Values go only into Supabase/GitHub
   dashboards — never chat, repo, or a committed `.env`.
3. Confirm Supabase Auth CAPTCHA/Turnstile status: if CAPTCHA is
   on, headless UI sign-in may be challenged. Do not disable
   production CAPTCHA for the synthetic and do not put a
   service-role key in GitHub secrets; use staging with test keys
   or accept best-effort alerting instead.

Until those secrets exist the synthetic job fails loudly — missing
proof is never reported as passing.

## Database migrations

Migration 021 codified the playback grants; migration 022 codifies
the remaining audit grant gaps (redis-cache `user_roles`,
publish-scheduled tracks/audit, delete-account library/audit,
slug redirects, preview tokens). After merging a migration, apply
it to production Supabase (SQL Editor) and run the matching
`supabase/tests/*.test.sql` privilege assertions. A merged migration
that was never applied does not fix production.

## Version history rule

Every merge bumps the semantic version and adds a CHANGELOG.md entry
naming the issue fixed, in the same PR. PATCH = bug fix, MINOR =
feature, MAJOR = big change. package.json is the source of truth;
package-lock.json and the latest CHANGELOG.md entry must match it
(contract-tested). After merge + deploy, tag the release
`v<version>` so version history is easy to inspect in Git.

## Rule for every future fix

RCA → root-cause fix → regression test in this gate → CI green →
merge → deploy → live proof (buildId/commit changed, synthetic or
feature check passes). Never weaken, skip, or allowlist a gate test
to make CI green; a red gate is a blocker to report, not to hide.

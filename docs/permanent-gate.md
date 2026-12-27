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

Branch protection must require the CI `check` job (and Sonar) for
merge; if that required-check setting is absent, a red gate is only
advisory — the repo owner must enable it in GitHub Settings →
Branches. The gate code cannot set that itself.

## Live synthetic (declined)

Owner declined synthetic setup on 6 Dec 2026 ("Athu vadam vidu"):
no dedicated listener account or GitHub secrets are required, and
synthetic must not block deployment or be reported as PASS. The
deployment cross-check manifest pins this decision; focus stays on
closing test gaps correctly. The scheduled synthetic workflow was removed; the harness config
remains only as dormant test code, not an active requirement.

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
merge → deploy → live proof (buildId/commit changed and the
feature check passes). Never weaken, skip, or allowlist a gate test
to make CI green; a red gate is a blocker to report, not to hide.


## Synthetic signed-playback never-repeat gate

Mandatory regression gate (CI skill rule): code-fix work must never repeat. Every synthetic/playback fix ships a permanent gate in `syntheticGate.test.js` in the same PR; no gate, no merge.

- Root cause first, logged with safe diagnostics only: `[signed-playback] stall-retry` / `final-state` with paused, currentTime, duration, readyState, networkState, errorCode, srcKind, mint statuses. Never log signed URLs, tokens, or credentials.
- Delivery/codec/host are separate checks: mint 200 is not playback. PASS requires signed src, full duration, and currentTime > 6.5s (past the 5s guest gate) in the live synthetic run.
- HLS first-fragment wait is 12s before MP3 fallback; the 800ms cap that raced attachMedia and reset src is forbidden by gate test.
- Synthetic config stays retries: 0 and autoplay-policy enabled; assertions are never weakened, skipped, or allowlisted to turn a run green.
- Deploy proof before synthetic proof: merge, deploy exact merge commit, then dispatch Synthetic with expected_sha = merged SHA. A synthetic run against stale production is UNVERIFIED, not PASS or FAIL of the fix.
- Report every verification as PASS, FAIL, or UNVERIFIED with run links. Queued/expected checks are UNVERIFIED, never green.
- Playlist duration gate (v1.2.72, synthetic #57): HLS attach requires a complete VOD playlist (ENDLIST + EXTINF total matching catalog duration); a truncated/windowed playlist falls back to signed MP3. Synthetic srcKind distinguishes `hls` (blob:) from `signed` (MP3) with buffered/seekable diagnostics.
- Late-hijack gate (v1.2.73): manifest timeout and first-fragment deadline stay inside the 12s engine race; shouldAttach is checked before attachMedia.

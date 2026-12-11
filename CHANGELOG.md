# Nandha Music — Version History

Simple maintenance history: which version fixed which issue.

## Version rule

- PATCH = bug fix (`1.1.1`)
- MINOR = feature (`1.2.0`)
- MAJOR = big change (`2.0.0`)
- Every merge bumps the version and adds the issue fixed here, in
  the same PR.
- `package.json` is the source of truth. `package-lock.json`, the
  latest entry below, generated `version.json`, and Settings →
  About → App version must show the same version.
- After merge + deploy, tag the release `v<version>` in Git.

## [1.2.9] - 2026-12-11

### Fixed

- Admin Royalties, Analytics and Dashboard read `play_events` in one request,
  so PostgREST's 1000-row cap silently under-counted any range with more
  plays (wrong royalty totals, short charts). They now page through the whole
  range (`src/lib/adminPlays.js`); at the hard cap (100k events) Royalties
  refuses to show a partial payout total and asks for a shorter range.
  Regression tests: `adminPlays.test.js`. Live admin check still pending.

## [1.2.8] - 2026-12-08

### Fixed

- Pages Function publish failure: the v1.2.7 deploy failed with
  `No such module "node:stream"` from the compiled functions
  worker because `wrangler.toml` declared no compatibility
  settings. Added `compatibility_date = "2026-12-08"` and
  `compatibility_flags = ["nodejs_compat"]` (Cloudflare Pages
  Wrangler configuration), regression-tested so they cannot be
  removed silently. Deploy must still run wrangler from the repo
  root so `./functions` is uploaded.

## [1.2.7] - 2026-12-08

### Fixed (P2 pending batch)

- Redis Home cache: non-admin SET now also verifies cover, coverOg,
  audio128 and audio320 against the published DB row (before, only
  slug + titles were checked, so arbitrary cover/audio URLs could be
  poisoned into the shared cache). Deploy the updated redis-cache
  Edge Function after merge.
- CSP reports: `/api/csp-report` is a real Cloudflare Pages Function
  (`functions/api/csp-report.js`, 204 + bounded log) instead of a
  404 placeholder. Deploy must run wrangler from the repo root so
  `./functions` is uploaded.
- Home tap targets under 44px fixed: account avatar 40→44px,
  track-card title link and streak Settings link get layout-neutral
  44px targets.
- publish-scheduled response now includes `remaining` (approved
  scheduled tracks still waiting; null if the count fails). Deploy
  the updated publish-scheduled Edge Function after merge.

## [1.2.6] - 2026-12-08

### Fixed

- Edge Function Deno tests (redis-cache, publish-scheduled,
  get-audio-url, delete-account) now run in CI (`deno` job in
  ci.yml) instead of never running.
- Mint limit: only successful mints count toward 60/hr and a
  same-track repeat within 60 s is deduped (migration 025
  `record_audio_mint`); failed/skip/prefetch attempts no longer
  cause 429 for real listeners. Apply migration 025 before
  deploying the updated get-audio-url function.

## [1.2.5] - 2026-12-08

### Fixed (P1 follow-up)

- Root cause of "no Turnstile on live signup" (1.2.4 verified live: no
  widget on sign-in or sign-up): the production build was made without
  `VITE_TURNSTILE_SITE_KEY`, and the app is intentionally fail-open without
  it. `deploy.yml` now runs `scripts/check-production-config.mjs` and refuses a
  build whose bundle lacks EXACTLY the Supabase URL and Turnstile site key
  declared in the deploy secrets, or that contains a Turnstile test key (no
  CLI path argument; 7 regression tests in `productionConfigCheck.test.js`).
  Manual deploys: `PREDEPLOY_PRODUCTION=1 bash scripts/pre-deploy-check.sh`.
  A hand-run `wrangler pages deploy` can still bypass it (see
  docs/signup-security.md); the check does not prove the key is valid in
  Cloudflare or that the Supabase dashboard enforces CAPTCHA.
- Still needs the owner: set the key in deploy secrets, redeploy, then enable
  CAPTCHA + Confirm email in the Supabase dashboard (docs/signup-security.md).

## [1.2.4] - 2026-12-07

### Fixed / hardened (P1 batch, no new features)

- Offline Pin export surface: pin cap lowered 50 -> 10 tracks (7-day TTL
  unchanged; signed-in + confirmed-email already enforced at mint). Docs
  corrected (signed URLs live 60 s, not 300 s).
- CI now applies every migration and runs every `supabase/tests/*.test.sql`
  against a throwaway Postgres 16 (`scripts/run-sql-tests.sh`, new `sql` job);
  a bad migration can no longer reach production untested.
- Deploy workflow (`deploy.yml`): manual, approval-gated (GitHub Environment
  `production`), smoke-tested, auto-rollback on a failed smoke test.
- Uptime/signup monitor (`monitor.yml`, every 15 min): live smoke test + public
  Auth settings check (email confirmation must stay ON) + Turnstile wired.
- Scheduled-publish workflow retries and asserts `ok:true`; failures email the
  owner.
- Backup restore drill script (`scripts/restore-drill.sh`) and log table;
  signup security / SMTP / Turnstile verification guide
  (`docs/signup-security.md`).
- Not proven from here: first run of deploy.yml, SMTP delivery, server-side
  CAPTCHA enforcement, a real ReviveDB restore (all listed as unverified).

## [1.2.3] - 2026-12-07

### Fixed (P0 batch)

- TEST tracks can no longer be published or scheduled (trigger, applies
  to admins too); migration 023 moves any already-public TEST track
  back to draft.
- Play counting is server-side: `record_play`/`record_plays` RPC
  (sign-in required, blocked users and future release date/time excluded,
  published tracks only, 120 s per-user/track dedupe, 500/day/user cap).
  Direct client INSERT on `play_events` revoked.
- Home cache (`redis-cache`) SET by a non-admin is verified against
  published tracks (slug + titles); forged feeds get 422.
- Scheduled releases publish unattended: `publish-scheduled` accepts a
  constant-time `x-cron-secret` (function secret `CRON_SECRET`), a
  5-minute GitHub Actions workflow calls it, and each cron publish is
  logged to `security_events` (migration 024).
- Needs manual apply of migrations 023-024 and the secrets listed in
  `.github/workflows/publish-scheduled.yml`; SQL test
  `supabase/tests/023_...` and Deno tests not yet run on a database.

## [1.2.2] - 2026-12-07

### Fixed

- Intermittent Malaiyoram first-click Loading stall/reset when
  switching tracks: the previous track is now paused and cleared
  immediately while the next signed URL mints, so its timeupdate
  cannot overwrite the new track or compete for media loading.
  Concurrent prefetch/click mints for the same track are deduped,
  and a transient `audio.play()` rejection retries once with a
  fresh signed URL before showing the failure notice. Pinned by
  regression tests.

## [1.2.1] - 2026-12-07

### Fixed

- Tigris signed playback uses the verified
  `nandha-music-audio.t3.tigrisfiles.io` host in the Edge signer,
  CSP, E2E mocks and contract tests. The v1.2.0
  `t3.storage.dev` host produced `SignatureDoesNotMatch` on live
  signed Range requests and broke playback; the exact-host contract
  now pins the working host with no wildcard. SigV4 canonical
  sorting also uses byte/codepoint order, not `localeCompare`
  (which ordered `response-*` before `X-Amz-*` and invalidated the
  signature), pinned by contract test.
- Sentry `Error: [object Object]` (NANDHA-MUSIC-4, cache
  `play_events` write): plain Supabase error objects are normalised
  to message plus validated code/status and scrubbed truncated
  details/hint; arbitrary fields are dropped. Expected guest
  play-flush auth rejection no longer reports to Sentry, while a
  signed-in auth rejection is preserved and reported. Pinned by
  regression tests.

## [1.2.0] - 2026-12-07

### Added

- Private Tigris audio path for full songs and pre-cut guest previews:
  guests can sign only the 5-second preview object (30-second URL),
  signed-in users sign the full song for 60 seconds after the existing
  email/blocked/rate-limit/mint-log checks, and Admin/artist uploads
  use exact-key signed PUTs with server role/size/type verification.
  Supabase remains database/login/covers and is only a migration
  fallback until `TIGRIS_AUDIO_MODE=required` is proven live. No
  permanent audio URL or Tigris secret is exposed to the client.
  Honest limit: a browser-visible signed URL can be copied until it
  expires and playable audio can be captured; download is not claimed
  impossible. Live object sync/secret/CORS/deploy proof remains a
  release gate, so this entry does not claim Tigris is live yet.

## [1.1.7] - 2026-12-06

### Fixed

- Search suggestions no longer 404 on no-result searches: the
  client reused the `search_tracks` params (including `p_folded`)
  for `search_suggestions(p_query, p_limit)`, and PostgREST
  resolves RPCs by named-argument set. Suggestions now send the
  exact signature, pinned to migration 014 by a contract test;
  the e2e mock rejects wrong params like PostgREST, so the
  console/network gate fails if this returns.
- Press Kit lazy images reserve explicit dimensions: the cover,
  logo and lockup now carry width + aspect-ratio (1:1, 1:1, 2:1),
  and every lazy-loaded image in the app must have width/height
  (contract-tested), so Chrome DevTools reports no lazy-image
  dimension issue and pages do not jump while images load.

## [1.1.6] - 2026-12-06

### Fixed

- Admin no longer crashes with “Something went wrong”: the service
  worker required the entry-CSS sentinel in every CSS chunk and
  rejected valid lazy Admin CSS. The sentinel is now scoped to
  `index-*.css`; lazy CSS needs a non-empty `text/css` body, caches
  moved to v5, and pre-deploy dispatches every built CSS asset
  through the service worker.
- Console issues found by Chrome DevTools MCP: every form field now
  has an id or name; guests no longer call the Redis write proxy and
  trigger an expected 401; the PWA install event is no longer
  deferred without a custom install UI; desktop content reserves
  cookie-banner height.

## [1.1.5] - 2026-12-06

### Added

- Deployment cross-check gate: every deployment now cross-checks
  the machine-readable `docs/deployment-cross-check.json` manifest
  (returning stale-cache phone, CSS applied, guest, signed-in,
  admin, console, version/build identity, headers,
  rollback/version record and known core gaps) in pre-deploy/CI.
  A missing/stale row, inventory drift, or a verified row without
  evidence and a regression test blocks the deploy, so old
  problems cannot repeat silently. Broken/unverified rows stay
  listed as known gaps, never PASS. Synthetic monitoring stays
  declined by owner decision and is not required.

## [1.1.4] - 2026-12-06

### Fixed

- Returning phone could load the app completely unstyled when a
  stale cache served empty/truncated CSS: React mounted, so the
  boot guard never fired. Boot now also verifies the stylesheet
  actually applied (CSS sentinel) and self-recovers once without
  clearing login or pinned audio; the service worker validates
  script/style bodies (app CSS must carry the sentinel), discards
  invalid cached assets, retries once bypassing cache, and shell
  caches moved to v4. Regression gate covers unstyled mount,
  empty/sentinel-less cached CSS and invalid-asset retry.

## [1.1.2] - 2026-12-06

### Fixed

- Deployment updates now reach an already-open tab: the app checks
  for a new service worker every 5 minutes and when the tab becomes
  visible, reloads exactly once when the new worker takes control
  (loop-guarded), and restores the same track at the saved position
  on next play. Login and queue are preserved.

## [1.1.1] - 2026-12-06

### Fixed

- Stale service-worker cache could leave returning phones on the
  “taking too long to load” screen after Reload. Boot now
  self-recovers once without clearing login or pinned audio;
  cached assets are revalidated and asset/navigation fetches time
  out instead of stalling forever. Regression gate covers corrupt
  cached JavaScript, stalled fetches and recovery-loop prevention.

## [1.1.0] - 2026-12-06

### Added

- Semantic version + version history for simple frontend
  maintenance: Settings shows `Version 1.1.0` with the build id
  below it, `version.json` carries `version`, and this changelog
  records what each version fixed.

## History before version numbers

These fixes shipped before semantic version numbers started, so no
version is invented for them. Newest first.

### 2026-12-06 — PR #57 — build `mxat9bc4-c140d64b`

- Fixed: console zero-error / zero-warning gate now covers every
  core Playwright spec; admin health probe no longer creates a
  console 401.

### 2026-12-06 — PR #56 — build `mxas39ua-38bbf8f8`

- Fixed: Playwright core suite runs with no skips; security tests
  added; player bar no longer covers track-row tap targets.

### 2026-12-05 — PR #55 — build `mxao7llq-2a7a0fd2`

- Fixed: forgot-password, reset-password, resend-confirmation and
  session-expired flows wired to real auth methods; sleep-timer
  crash removed.

### 2026-12-05 — PR #53 — build `mxanjuoe-384e06c3`

- Fixed: permanent regression gate added (zero-console fixture,
  grant/policy contract, release provenance); migration 022
  codified missing database grants and owner-artist draft access.

### 2026-12-05 — PR #52 — no deploy needed

- Fixed: signed-in playback 500 error codified in migration 021
  (service-role grants for profiles, audio mint log and security
  events) with SQL + CI regression tests.

# Nandha Music — Error + Performance Monitoring (Sentry)

Item #4 (29 Nov 2026). Sentry on the free **Developer plan** — no card,
5,000 errors/month, 10,000 performance units/month, 1 user seat. The
code side is done; the account side below is a **morning step** (the
agent has no browser access and must never sign up for a service).

## What is wired in code

- `src/lib/monitoring.js` — `initMonitoring()` (called from
  `src/main.jsx`, fire-and-forget, never blocks boot), `reportError()`
  (the single reporting choke point), `scrubSentryEvent()` (the
  `beforeSend` scrubber), `getRelease()` / `getMonitoringStatus()`.
- Sentry is **off unless `VITE_SENTRY_DSN` is set**. With no DSN the
  app works exactly as today: errors go to the in-memory ring buffer
  (`window.nandhaErrors`, `src/lib/errors.js`) and nothing leaves the
  device. The SDK chunk is only downloaded when a DSN is set
  (dynamic `import('@sentry/react')`).
- **Release = `nandha-music@<commitSha>`** from `version.json`
  (permanent gate, 5 Dec 2026; `scripts/write-version.mjs` writes
  buildId + commitSha + release on every build). Every Sentry event
  carries it, so an error can be tied to the exact commit; the
  per-deployment buildId stays in `/version.json`. See
  `docs/permanent-gate.md`.
- **Performance sampling 0.1** (10% of transactions) to stay inside
  the free tier. Session replay is off (`replaysSessionSampleRate: 0`).
- **PII scrubbing** (`beforeSend`, unit-tested): emails, JWTs,
  Supabase `sbp_` keys, `Bearer` tokens, password/secret/token/auth/
  cookie/session fields, and URL query strings + hashes are stripped
  from every event. `sendDefaultPii: false`. `event.user` keeps only
  `id` (a UUID); we never call `setUser`.
- **Tags** (low cardinality — never a user id, email, URL or message):
  `source` (ErrorBoundary, supabaseCatalog, supabaseAdmin,
  signedAudio), `table` (tracks, artists, albums, playlists, lyrics,
  storage), `op` (read, write, delete, signed_url_mint), `kind`
  (admin error kind: rls, permissions, network, storage, unknown).
- **Source maps**: `vite.config.js` enables `@sentry/vite-plugin`
  only when `SENTRY_AUTH_TOKEN` + `SENTRY_ORG` + `SENTRY_PROJECT`
  are all set (CI secrets). Local builds never need them — no token,
  no plugin, no sourcemaps emitted. Uploaded `.map` files are deleted
  from `dist` after upload (`filesToDeleteAfterUpload`), so maps are
  never served publicly.
- **CSP**: `public/_headers` already allows
  `https://*.ingest.sentry.io` in `connect-src` — without it the
  browser would block the SDK's event posts once a DSN is set.
- **Admin status strip** (`src/admin/components/StatusStrip.jsx`,
  `src/admin/lib/adminHealth.js`): a `/healthz`-style check with
  honest loading / ok / fail states — **Database** (head-count on
  `tracks`), **Storage** (1-object list from the public `covers`
  bucket, pre-existing), **Audio signing** (GET on the
  `get-audio-url` Edge Function — any HTTP response proves it is up;
  a GET is not a mint). No new backend service. The strip turns red
  whenever any probe fails.
- Diagnostics: `window.nandhaMonitoring.getStatus()` returns
  `{ enabled, release, buildId, commitSha }`.

## Morning steps (BLOCKED — needs Sathiya, browser)

### 1. Sentry signup (free, no card)

1. Go to https://sentry.io/signup/ and create the account
   (use `officialnandhamusic@gmail.com`).
2. Create an organisation (suggested slug: `nandha-music`) and a
   project: platform **React**, project slug suggested
   `nandha-music-app`. The Developer plan is free — do NOT pick a
   paid plan and do NOT add a card.
3. On the project setup page Sentry shows the **DSN** — copy it. It
   looks like `https://<public-key>@o0.ingest.sentry.io/<project-id>`.

### 2. Auth token for source-map upload

1. Sentry → user avatar → **Settings → Auth Tokens** (or
   https://sentry.io/settings/account/api/auth-tokens/).
2. **Create New Token**, name `nandha-music-ci`, scopes:
   `project:releases` and `org:read` (if the upload later fails with
   a permissions error, add `project:write` and retry).
3. Copy the token immediately — Sentry shows it only once.

### 3. Wire the secrets

Local (to verify once):

```bash
# in .env (never commit it)
VITE_SENTRY_DSN=https://<public-key>@o0.ingest.sentry.io/<project-id>
```

GitHub repo → **Settings → Secrets and variables → Actions** (the
CI build needs the DSN at build time — Vite embeds `VITE_*` vars
into the bundle, so a secret added after the build does nothing
until the next build):

| Secret | Value |
| --- | --- |
| `VITE_SENTRY_DSN` | the DSN from step 1 |
| `SENTRY_AUTH_TOKEN` | the token from step 2 |
| `SENTRY_ORG` | org slug (e.g. `nandha-music`) |
| `SENTRY_PROJECT` | project slug (e.g. `nandha-music-app`) |

### 4. CI workflow change (cannot be pushed by the agent token)

`.github/workflows/*` cannot be pushed via the Contents API, so the
agent could not ship this change — apply it by hand (or in the
morning PR review). In `.github/workflows/ci.yml`, in the
`Lint + tests + build` step, add the secrets as env so the build
embeds the DSN and uploads source maps:

```yaml
      - name: Lint + tests + build
        env:
          VITE_SENTRY_DSN: ${{ secrets.VITE_SENTRY_DSN }}
          SENTRY_AUTH_TOKEN: ${{ secrets.SENTRY_AUTH_TOKEN }}
          SENTRY_ORG: ${{ secrets.SENTRY_ORG }}
          SENTRY_PROJECT: ${{ secrets.SENTRY_PROJECT }}
        run: bash scripts/pre-deploy-check.sh
```

Without this step CI still passes (monitoring simply stays off in
the CI build) — it is not a merge blocker, only a provisioning step.

### 5. Verify (after the next deploy with the DSN)

1. Open the live site, open DevTools → Network: requests to
   `*.ingest.sentry.io` appear only after an error occurs.
2. Sentry → Issues: trigger a test error (e.g. open a bad route
   that throws, or use the admin editor with the network off) and
   confirm the event arrives with `release` =
   `nandha-music@<commitSha>` matching live `/version.json`, and tags `source` / `table` / `op`.
3. Open that event: confirm there is **no email, token, password or
   query string** anywhere in the message, stack, breadcrumbs or
   request data.
4. Admin → Dashboard: the status strip shows **Database OK /
   Storage OK / Audio signing OK** (each flips to its fail label if
   that backend is down; while probing it shows the `…unknown`
   label, never a false error).
5. Check the free-tier usage after a week (Sentry → Settings →
   Subscription): errors well under 5,000/month, performance units
   under 10,000/month. If performance units run hot, lower
   `SENTRY_TRACES_SAMPLE_RATE` in `src/lib/monitoring.js`.

## Rollback

Unset `VITE_SENTRY_DSN` (and the three `SENTRY_*` CI secrets) and
redeploy: monitoring turns off, the app is byte-for-byte the
pre-Sentry behaviour, and the status-strip probes keep working
(they do not depend on Sentry). No code change is needed to roll
back.

## On-call questions this answers

1. Did the last deploy introduce a new error type? (Issues, grouped
   by release — compare the current buildId against the previous one.)
2. Which backend is failing — DB, Storage, or the audio-signing
   function? (Status strip in admin; `table`/`op` tags in Sentry.)
3. Is a failure a permissions problem or an outage? (`kind` tag:
   rls / permissions / network / unknown.)


## API monitoring inventory (16 Dec 2026 — oru API kuda miss aga kudathu)

Every API failure captures PostHog `api_error` with properties
`service` + `status` + `code` ONLY (no PII, no secret, no URL),
throttled 1/min per service+status in `src/lib/posthog.js`.
Consent-gated like every PostHog event. Dashboard: PostHog →
Activity/Insights, filter event = `api_error`, break down by
`service` (add as insight on the E2E Monitoring dashboard).

| # | API | service value | Monitor method | Last proof |
|---|-----|---------------|----------------|------------|
| 1 | Edge get-audio-url | `get-audio-url` | mint caller capture (signedAudio.js) | live mint 200 in playback check; play_timing 806/808 ms 16 Dec |
| 2 | Edge redis-cache | `redis-cache` | write-proxy capture (redisGuard.js) | live 400 found 16 Dec 20:16 IST (coverSmall allowlist), fixed v1.2.34, Edge redeploy + live 200 pending |
| 3 | Edge delete-account | `delete-account` | caller capture incl. 404 not-deployed | destructive — no live call; code-path + unit contract only |
| 4 | Edge publish-scheduled | `publish-scheduled` | caller capture (scheduledPublish.js) | admin-only trigger; hourly cron is server-side, client capture on manual trigger fail |
| 5 | Supabase Database | `supabase-database` | central fetch classifier (supabase.js) 4xx/5xx/network | heartbeat Database OK 16 Dec |
| 6 | Supabase Auth | `supabase-auth` | central classifier 429/5xx/network (wrong-password 4xx excluded) | heartbeat Auth OK, login live 16 Dec |
| 7 | Supabase Storage | `supabase-storage` | central classifier 4xx/5xx/network | heartbeat Storage OK 16 Dec |
| 8 | Upstash Redis | `upstash-redis` | GET failure capture + Sentry report (redisGuard.js) | heartbeat Redis OK (ping/read) 16 Dec; write path is #2 |
| 9 | Tigris signed audio | `tigris-audio` | final unplayable capture (PlayerContext onError) | live play 806/808 ms 16 Dec |
| 10 | PostHog | — | heartbeat_status + admin strip "PostHog connected"; api_error into PostHog about PostHog itself is impossible (self) | $pageview/play_timing/heartbeat_status arrived live 16 Dec |
| 11 | Sentry | — | heartbeat/admin strip "Sentry connected" + local error ring; transport failure cannot report itself | heartbeat Sentry connected 16 Dec |

A new API must be added to this table with its capture path in
the same change; a missing row = monitoring gap, never PASS.

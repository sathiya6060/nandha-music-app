# Nandha Music — Staging Environment

How to stand up a staging copy of the app (staging Supabase project +
Cloudflare Pages preview env), and how the E2E projects use it.

> **Status, 29 Nov 2026 (backlog item #8): the staging Supabase project
> does NOT exist yet.** Creating it is a dashboard job — there is no
> API/CLI path from this VM — so it is logged as **BLOCKED, morning
> step** below, with the exact clicks. Everything in this doc that does
> not need the dashboard is already done: the Playwright `listener` and
> `admin` projects, the CI wiring description, and the preview-deploy
> commands.

## 0. What staging is for

- Preview deploys of PRs run against staging data, never production:
  a bad migration, a bad seed, or a destructive admin test cannot touch
  the live catalog, live play counts, or the live `officialnandhamusic`
  admin account.
- The `listener` and `admin` Playwright projects run against staging
  previews (see §6). The `guest` project keeps running against the
  local `vite preview` build in CI, as today.

## 1. Create the staging Supabase project — BLOCKED (dashboard)

No staging project exists. Do this in the browser, signed in to the
same Supabase account that owns production:

1. https://supabase.com/dashboard → **New project**.
2. Name: `nandha-music-staging`. Database password: generate one and
   store it in the password manager (it is only used for direct DB
   access; the app never needs it).
3. Region: the **same region as production** (production → Settings →
   General → Region — check it first; do not guess).
4. Plan: **Free** (the app is free-tier only, always — same as
   production).
5. Wait for provisioning, then open the project → Settings → API and
   note the **Project URL** and **anon / publishable key**. They go in
   the Pages Preview env (§4), never in the repo.

## 2. Database — migrations, in order

Apply in the staging project's SQL Editor, in file order. A fresh
project has no rows, so the "not idempotent, do not re-run" warnings
in `docs/setup.md` do not apply here — but apply each file **once**:

| File | Notes |
| --- | --- |
| `supabase/migrations/001_schema.sql` | Base schema. |
| `002_gapfix_columns.sql` | |
| `003_user_library.sql` | Likes / follows / playlists tables. |
| `004_play_counts_trigger.sql` | |
| `005_rls_hardening.sql` | RLS hardening; grants `authenticated` EXECUTE on `is_admin()`. |
| `006_storage_policies.sql` | Storage RLS for the `audio` (private) and `covers` (public) buckets. |
| `007_admin_users_rpc.sql` | `admin_list_users()` / `admin_set_user()` — the Users admin page needs it. |
| `008_admin_analytics_reads.sql` | Analytics reads. |
| `009_service_role_tracks_read.sql` | |
| `010_tighten_play_events_user_id.sql` | |
| `011_previews_bucket.sql` | Public `previews` bucket for the guest 5 s clips (PR #20, now on `main`). |

Do **not** apply any migration from an unmerged PR branch —
staging mirrors `main`. Migration `011` (previews bucket) is now on
`main` (PR #20 merged 29 Nov 2026), so apply it here with the rest.

Verify with the check queries at the bottom of `005`/`006` (policy
lists), and confirm `is_admin()` is callable as `authenticated`.

## 3. Seed data — staging catalog

There is no checked-in seed SQL for the track rows (the repo only
carries the lyrics-seed generator `supabase/build_seed_sql.py`, which
is pending, not applied). Seed staging by copying the **published**
rows out of production — never by hand-typing track data:

1. In production → SQL Editor, export the published catalog (artists,
   albums, tracks, lyrics, playlists, playlist_tracks). Keep the
   export to the three real songs — **do not copy the `TEST` track**
   (an E2E/live-verify artifact) and do not copy `play_events`,
   `profiles`, or `user_roles` (staging gets its own users, §5).
2. In staging → SQL Editor, run the export. Confirm the three tracks
   are `status = 'published'`.
3. Storage: in staging → Storage, create the buckets if migration 006
   did not (names must match production: `audio` **private**,
   `covers` **public**). Upload the three covers to `covers/` and the
   three mp3s to `audio/` with the **same object names as production**
   (the track rows store those names).
4. Lyrics: run the pending lyrics seed
   (`supabase/build_seed_sql.py` → the generated
   `supabase/seed-malaiyoram-marakka-vaazhvinil-lyrics-2026-11-27-PENDING.sql`)
   against staging first — it is the rehearsal for production. Only
   after it verifies on staging should it be applied to production.

## 4. Pages preview env — point previews at staging

Production deploys use the Production env; **preview deploys must use
the staging values**, or a PR preview would read/write production:

1. Cloudflare dashboard → Workers & Pages → `nandhamusic` →
   Settings → Environment variables → **Preview** (not Production):
   - `VITE_SUPABASE_URL` = staging Project URL (§1 step 5)
   - `VITE_SUPABASE_ANON_KEY` = staging anon key
   - `VITE_UPSTASH_REDIS_REST_URL` / `VITE_UPSTASH_REDIS_REST_TOKEN`
     = the **staging** Redis database (§7) — the browser token must be
     the **read-only** token, exactly as in production.
2. Vite embeds `VITE_*` vars **at build time** — a preview built
   without the Preview env vars ships a bundle with no Supabase config
   (this exact mistake broke production on 29 Nov 2026 as build
   `mx0t0y6o`: the live JS had zero Supabase URL refs). Verify every
   preview build the same way: the built JS must contain the staging
   Supabase URL (`grep -o 'https://[^"]*\.supabase\.co' dist/assets/*.js
   | sort -u` — it must show the **staging** host, never production).
3. Preview deploy for a branch (from a checkout with the staging env
   exported for the build):

```bash
VITE_SUPABASE_URL=<staging-url> \
VITE_SUPABASE_ANON_KEY=<staging-anon-key> \
VITE_UPSTASH_REDIS_REST_URL=<staging-redis-url> \
VITE_UPSTASH_REDIS_REST_TOKEN=<staging-redis-readonly-token> \
npm run build
npx -y wrangler@4 pages deploy dist --project-name nandhamusic --branch <branch>
```

   Never deploy a preview with `--branch main`, and never deploy to
   production from a staging build.

## 5. Test accounts — CI secrets (morning step)

The `listener` and `admin` Playwright projects sign in with throwaway
accounts supplied **only** through environment variables — never
hardcoded, never committed. Create the accounts in the **staging**
project (and, for CI runs against the local preview build, the same
emails must exist in production — CI has no staging project yet, so
until §1 is done the secrets point at throwaway accounts in
production; move them to staging when it exists):

1. **Listener account** — sign up in the app (or create in the Auth
   dashboard with **auto-confirm** / confirmed email — the E2E sign-in
   cannot click a confirmation link). It must be a `listener` role
   (the default): it must **not** be the admin email and must have no
   `user_roles` row.
2. **Admin account** — a second account, then bootstrap it exactly as
   `docs/setup.md` §3 does for production (same SQL, staging email):

```sql
insert into public.user_roles (user_id, role)
select id, 'admin' from auth.users
where email = '<staging-admin-test-email>'
on conflict (user_id, role) do nothing;
```

3. Add the four values as GitHub repo secrets (Settings → Secrets and
   variables → Actions → New repository secret):

   | Secret | Value |
   | --- | --- |
   | `E2E_LISTENER_EMAIL` | listener test account email |
   | `E2E_LISTENER_PASSWORD` | listener test account password |
   | `E2E_ADMIN_EMAIL` | admin test account email |
   | `E2E_ADMIN_PASSWORD` | admin test account password |

   The workflow passes them to the E2E step as env vars (see the
   workflow diff in the item #8 PR body — workflow files cannot be
   pushed by the automation token, so that hunk is applied via the web
   UI). **Without the secrets both projects skip cleanly and CI stays
   green** — a missing secret is never a failure.
4. Housekeeping: the listener account accumulates test playlists and
   likes (the create-playlist test syncs to Supabase, and on main
   there is no playlist-delete UI yet — that lands with PR #3). They
   are invisible to other users and harmless; purge them from the
   dashboard when they get noisy. Never use the real
   `officialnandhamusic@gmail.com` admin account for E2E.

   **Known gap — delete-account CORS (found 29 Nov 2026, item #8):**
   the `delete-account` Edge Function allowlists only
   `https://nandhamusic.pages.dev` (plus `http://localhost:5173` when
   `ALLOW_LOCAL_DEV=true`). A preview origin — local `vite preview`
   (`http://localhost:4173`) or a branch preview
   (`https://<branch>.nandhamusic.pages.dev`) — is NOT allowlisted, so
   the in-app delete fails there with "Could not delete the account.
   Try again later." (browser CORS preflight rejection; the function
   itself is fine — a direct call with the same token returns
   `{ ok: true }`). The listener sign-up test therefore falls back to
   deleting the throwaway account through the API with the same
   session token (`deleteAccountViaApi` in `e2e/auth.js`, `page.request`
   is not CORS-bound), so no test account is left behind either way.
   **Follow-up (separate PR, needs a function redeploy):** allowlist
   `https://*.nandhamusic.pages.dev` in
   `supabase/functions/delete-account/index.ts` so in-app deletion
   works from staging/PR previews too.

## 6. Edge Functions on staging

Deploy the same three functions to the staging project, and keep
**Verify JWT ON** for all three:

```bash
supabase functions deploy get-audio-url
supabase functions deploy redis-cache
supabase functions deploy delete-account
```

Secrets (`SUPABASE_URL` / `SUPABASE_ANON_KEY` /
`SUPABASE_SERVICE_ROLE_KEY` are auto-injected). `redis-cache` needs
the staging `UPSTASH_REDIS_REST_*` secrets set in the staging
dashboard (full-access token, server-side only — never in `VITE_*`).

## 7. Upstash Redis for staging — separate database, not a prefix

The Home cache key is **hardcoded** (`nandha:nandha-cache-v1:home`,
`src/lib/redisGuard.js`) — there is no per-environment key prefix.
Staging **must** use its own Upstash Redis database, or staging
previews would serve production's cached home feed (and staging admin
writes would invalidate production's cache):

1. Upstash console → Create Database → name it `nandha-music-staging`,
   same region as the Supabase staging project, **Free** tier.
2. REST API → copy the REST URL, the **read-only** token (for the
   Pages Preview env, §4) and the full-access token (for the staging
   `redis-cache` function secrets, §6).
3. The 450K/month budget guard (`VITE_REDIS_MONTHLY_BUDGET`) applies
   per database — staging starts with its own full budget.

## 8. Running E2E against staging

```bash
# Local preview build, default (CI behaviour): all three projects,
# guest against the local build, listener/admin skipped without secrets.
npm run test:e2e

# One project only:
npm run test:e2e -- --project=listener
npm run test:e2e -- --project=admin

# Against a staging preview deployment instead of the local build:
PLAYWRIGHT_BASE_URL=https://<branch>.nandhamusic.pages.dev \
E2E_LISTENER_EMAIL=<...> E2E_LISTENER_PASSWORD=<...> \
E2E_ADMIN_EMAIL=<...> E2E_ADMIN_PASSWORD=<...> \
npm run test:e2e -- --project=listener --project=admin
```

`PLAYWRIGHT_BASE_URL` overrides the local `vite preview` server
(the config skips starting it when the variable is set). The guest
project's `redis-cache-auth` spec always calls the **production**
function URL from `.env` — it is not a staging check and stays in the
guest project.

## 9. CI gate — all three projects run on every PR and block merge

`.github/workflows/ci.yml` runs `npm run test:e2e` (all Playwright
projects) on every PR to `main` and every push to `main`. A failing
project fails the job, and a failing job blocks the merge — there is
no merge path that skips CI. The projects and their skip rules:

| Project | Spec | Needs | Without it |
| --- | --- | --- | --- |
| `guest` | `e2e/guest.spec.js`, `e2e/no-demo-data.spec.js`, `e2e/redis-cache-auth.spec.js` | nothing (runs in CI with no backend; backend-only tests skip, error-state tests run) | — |
| `listener` | `e2e/listener.spec.js` | `E2E_LISTENER_EMAIL` / `E2E_LISTENER_PASSWORD` + a backend | all tests skip |
| `admin` | `e2e/admin.spec.js` | `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD` + a backend | all tests skip |

Skipped-without-secrets is the **designed** state until §5 is done —
it is not a gap, and no test is ever skipped to make the suite pass:
every skip has a named reason in the report (`test.skip(condition,
reason)`), and the guest project — which needs no secrets — runs its
full assertions on every PR.

## 10. Morning checklist (everything still BLOCKED)

- [ ] §1 — create the `nandha-music-staging` Supabase project
      (dashboard; free tier; same region as production).
- [ ] §2 — apply migrations `001`–`011` to staging, in order.
- [ ] §3 — seed the three published tracks + covers + mp3s + lyrics.
- [ ] §4 — set the four Preview env vars on the Pages project.
- [ ] §5 — create the listener + admin test accounts; add the four
      `E2E_*` GitHub secrets; apply the workflow diff from the item #8
      PR body via the web UI (workflow files cannot be pushed by the
      automation token).
- [ ] §6 — deploy the three Edge Functions to staging; set the
      staging Upstash secrets on `redis-cache`.
- [ ] §7 — create the staging Upstash database (read-only token for
      Preview env, full-access token for the function).
- [ ] Verify: `PLAYWRIGHT_BASE_URL=<staging preview> npm run test:e2e
      -- --project=listener --project=admin` — all green, zero skips.
- [ ] Follow-up (separate PR + `delete-account` redeploy): allowlist
      `https://*.nandhamusic.pages.dev` in the delete-account function
      (§5) so in-app deletion works from previews, not just production.
- [ ] Purge the one stray throwaway account left by the item #8
      verification runs (Supabase Dashboard → Auth → Users, filter
      `e2e-listener-*@nandhamusic.test`): the first e2e run's account
      (created ~20:30 IST 28 Nov 2026; its exact address was lost when
      the service restarted mid-run). The second run's account was
      deleted via the API and verified gone.

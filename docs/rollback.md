# Nandha Music — Rollback + keep-alive (S11, 27 Nov 2026)

## Rollback

Cloudflare Pages keeps **every** deployment — a bad deploy is never
destructive. Roll back in one of two ways:

### Option A — Dashboard (fastest, no rebuild)

1. Cloudflare dashboard → Workers & Pages → `nandha-music` →
   **Deployments**.
2. Find the last good deployment (see "Deployment ids" below for the
   known-good ones) → **⋯ → Rollback to deployment** (or "Retry
   deployment" on that row, depending on the dashboard wording).
3. Wait for the deployment to go live, then verify:
   `https://nandha-music.pages.dev/` renders at 390px, the track
   page plays, and `/version.json` shows the rolled-back `buildId`.

### Option B — Redeploy the previous build

1. Rebuild the previous known-good source (GitHub repo
   `sathiya6060/nandha-music-app`, previous commit) with
   `npm run build` — or, if the old `dist/` is still on disk, use it
   as-is.
2. Deploy it with the deploy script (do NOT hand-roll the API calls):
   `python3 ~/workspace/custom-connectors/custom.cloudflare/bin/pages_deploy.py`
   It prints the new deployment id — record it below / in MEMORY.md.
3. Verify as in Option A, step 3.

### Deployment ids (record every deploy here AND in MEMORY.md)

| Deployment id | Date (IST) | Build id | What shipped |
|---|---|---|---|
| `48a96ba1` | 26 Nov 2026 23:30 | `mwxuwajb-48082d52` | Emil UI polish + OCR fixes + Ponytail deletions + redisGuard (latest known-good before Phase 4) |
| `37a6f0d0` | 26 Nov 2026 22:47 | `mwxtc7fu-3428bbec` | redisGuard + tiered load-balancing |
| `26dbac4b` | 26 Nov 2026 22:30 | `mwxsoy37-05831e7e` | Ponytail deletions |
| `cc25fb0f` | 29 Nov 2026 01:05 | `mx0t7x3u-d74cc493` | PR #19 merged (Fix #1: JWT on redis-cache SET/DEL) — current live known-good. Rebuilt with `.env` copied in; the earlier `mx0t0y6o` build from a clean copy WITHOUT `.env` shipped no Supabase config and is NOT known-good. |

## Tigris audio rollback (v1.2.0)

Do not delete Supabase audio during migration. If Tigris playback or
upload fails, set Edge secret `TIGRIS_AUDIO_MODE=off` (or return to
`fallback`) and redeploy/restart the Edge Function as required by
Supabase; the client then uses legacy Supabase audio paths. Keep the
private Tigris objects for diagnosis/retry. Only set
`TIGRIS_AUDIO_MODE=required` after object inventory, unsigned-access
failure, signed Range/expiry, guest preview, signed-in full playback,
Admin upload, CSP/headers and DevTools checks pass live. Rollback of
Pages alone does not change Edge secrets, so verify both layers and
`/version.json` buildId after any rollback.

## Full restore drill — disaster recovery (item #7, 29 Nov 2026)

This is the runbook for "the Supabase project is gone / corrupted".
It assumes the free-tier backup setup in `docs/backups.md` (ReviveDB
weekly backups + storage inventory). **RPO: up to 7 days of data
loss** (weekly backups — stated plainly in `docs/backups.md`).
**RTO: ~2–4 hours** once rehearsed; allow a full day the first time.
Practice this on a staging/empty project — never rehearse over prod.

### 0. Decide: restore in place, or rebuild fresh?

- **Data corruption / bad admin edit, project still exists:**
  restore the DB from the backup into the SAME project (step 1a).
  Storage objects are usually untouched — verify with the inventory
  (step 2) before re-uploading anything.
- **Project deleted / paused beyond recovery / unrecoverable:**
  create a NEW Supabase project and rebuild it (steps 1b, 3, 4, 5).
  This is the longer path — it is the one timed for the RTO above.

### 1a. Restore the DB from a ReviveDB recovery point (same project)

1. ReviveDB dashboard → the `nandha-music` project → recovery
   points → pick the **newest verified** point (verified =
   restore-tested; never pick an unverified one).
2. Restore → **same project**. Confirm the point's timestamp so you
   know what is lost (everything after it).
3. Wait for the restore to finish, then check in the Supabase
   dashboard → Table Editor: `tracks`, `playlists`, `liked_tracks`,
   `play_events`, `profiles`, `user_roles` all present with
   plausible row counts (compare with the last known counts — Home
   showed 4 published tracks on 29 Nov 2026).
4. **Do NOT re-apply migrations after a ReviveDB restore** — the
   backup carries the schema with it. Re-applying `001`/`003` (not
   idempotent) on top would error or corrupt. Migrations are only
   re-applied on the fresh-project path (step 1b).

### 1b. Rebuild the DB on a fresh project (project lost)

1. Create a new Supabase project (free tier) in the dashboard.
2. Restore the newest ReviveDB recovery point **into the new
   project**. If ReviveDB restore-to-new is unavailable, restore
   into the project from a downloaded `pg_dump` instead
   (ReviveDB lets you download a recovery point in Postgres format).
3. If no ReviveDB point exists at all (signup never done — the
   pre-29-Nov state): apply migrations **in order, 001 → 010**
   (plus `011` once PR #20 merges) via the SQL Editor, exactly as
   `docs/setup.md` §2 documents. `001`/`003` are not idempotent —
   run each file once. Then re-create the first admin with the
   `user_roles` insert in `docs/setup.md` §3, and re-enter the
   Edge Function secrets (`docs/setup.md` §4). Data entered by hand
   after that is unrecoverable — this is the "no backups" outcome
   this doc exists to prevent.
4. Update the app config to the new project: `VITE_SUPABASE_URL` /
   `VITE_SUPABASE_ANON_KEY` in `.env` and in the deploy
   environment, then rebuild (see "Rebuild" note in step 5 — `.env`
   must be present at build time or the bundle ships with no
   Supabase config).

### 2. Restore storage buckets (audio / covers / previews)

1. Compare the live bucket listing against the last inventory JSON
   in `backups/` (`node scripts/backup-storage.mjs --live` writes a
   fresh one — run it first so you know what is actually missing).
2. If ReviveDB restored the buckets with the DB, verify counts
   match the inventory; done.
3. If objects are missing: re-upload from the off-machine copies
   kept under `docs/backups.md` § Storage. Buckets:
   - `audio` — **private**, admin-only (policies in migration
     `006`). Re-upload via the admin panel or dashboard; verify a
     signed URL plays.
   - `covers` — **public** read, admin-only write. Re-upload, then
     check a cover URL loads publicly.
   - `previews` — **public** (created 29 Nov 2026, PR #20 dashboard
     step; 4 clips). Re-cut from `~/workspace/preview-clips/` if
     the clips are gone; the pre-cut procedure is PR #20.
4. If a bucket itself is missing, recreate it in the dashboard with
   the same name + visibility, then re-apply migration `006`
   (idempotent) for the storage policies — and `011` for `previews`
   once PR #20 merges.

### 3. Re-apply migrations in order — only on the fresh-project path

On a ReviveDB restore (1a) this step is **skipped** (schema comes
with the backup). On a fresh empty project (1b) without a ReviveDB
point, apply `001` → `010` in order as `docs/setup.md` §2 says.
Verify after: the policy-list queries at the bottom of `005`/`006`
return the expected rows. Never apply a migration to prod that has
not first passed the staging dry-run (`docs/backups.md` §
"Migration dry-run on staging before prod").

### 4. Redeploy Edge Functions

From a checkout with the Supabase CLI linked (or the dashboard):

```bash
supabase functions deploy get-audio-url
supabase functions deploy redis-cache
supabase functions deploy delete-account
```

Leave **Verify JWT ON** for all three. Secrets
`SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY`
are auto-injected; `redis-cache` needs the two
`UPSTASH_REDIS_REST_*` secrets set in the dashboard (full-access
token, server-side only — see `docs/setup.md` §4/§5). Verify:
anonymous `SET` to `redis-cache` → 401; a guest signs preview only
(30 s); a signed-in play signs the full song (60 s).

### 5. Redeploy Pages (the frontend)

1. Rebuild from a clean main checkout **with `.env` copied in
   first** — Vite embeds `VITE_*` at build time; a build without
   `.env` ships a bundle with no Supabase config (this broke
   production on 29 Nov 2026 as build `mx0t0y6o`).
2. Run `bash scripts/pre-deploy-check.sh` **unpiped** (lint + vitest
   + build), then deploy with wrangler only
   (`python3 ~/workspace/custom-connectors/custom.cloudflare/bin/pages_deploy.py`).
3. Verify the new `buildId` changed in `/version.json` and the live
   JS bundle contains the Supabase URL (`grep -c` > 0) — a "deploy
   success" line alone proves nothing.
4. If the rebuild is impossible (no checkout handy), roll back to
   the last known-good deployment in the table above instead
   (Option A at the top of this file) — but note that only restores
   the frontend, not data.

### 6. Verify — smoke list (all must pass before calling it done)

- [ ] Home loads at 390px with real tracks (no "demo", no
      "Couldn't load the music").
- [ ] A track plays; guest preview ends at 0:05 with the banner;
      signed-in plays the full song.
- [ ] `/version.json` `buildId` matches the deployed build.
- [ ] `/login` works; admin login reaches `/admin`; admin can save
      a track edit (proves authed writes work).
- [ ] Play counts move (play a track, check the count changes).
- [ ] Security headers live (CSP/HSTS — wrangler-applied `_headers`).
- [ ] Upstash guard healthy (Home loads fast; no Redis errors in
      the `redis-cache` logs).
- [ ] Covers load on Home and track pages.

### After the drill

Record it below (date, recovery point used, path taken, RTO
actually achieved, smoke result). A drill that fails is a P0: fix
it before any feature work. Also update `docs/backups.md` if any
step in this runbook turned out wrong.

### Restore log

| Date (IST) | Recovery point | Path | Result |
| --- | --- | --- | --- |
| — | — | — | No restore has ever been run. First drill due after the ReviveDB morning signup. |

> Before Phase 4 these ids lived ONLY in MEMORY.md. Keep this table
> updated on every deploy — the dashboard lists deployments too, but
> this table is the fast path when the site is down and nobody
> remembers which id was good.

### What rollback does NOT fix

- **Supabase data** (tracks/albums/playlists/roles) — rollback only
  restores the frontend build. A bad admin edit is undone in the
  admin panel / Supabase dashboard, not by redeploying.
- **The service worker**: a rolled-back build ships its own `sw.js`;
  a tab that already holds the newer SW updates on next visit (the
  app shows the "New version available — Refresh" banner). A poisoned
  SW cache still needs one full tab close + fresh reopen.
- **Signed audio URLs** are minted per play (guest preview 30 s; signed-in full song 60 s) — unaffected.

## Keep-alive ping (not built yet — future work)

**Why:** Supabase free projects **pause after 7 days idle** and
Upstash free databases **archive after 30 days idle**. A small
scheduled ping solves both; none exists yet.

**What to ping (important):** pinging the static
`https://nandha-music.pages.dev/version.json` only proves Pages is
up — it never touches Supabase or Upstash, so it keeps **nothing**
alive. A real keep-alive must exercise both backends:

- **Supabase:** any read that reaches PostgREST — e.g. a scheduled
  headless load of the home page (the home feed queries tracks), or a
  `GET` to the Supabase REST endpoint for `tracks?select=id&limit=1`
  with the anon key.
- **Upstash:** a Redis-guarded read — the same home-page load does it
  once Redis is configured (guard tier: memory → localStorage →
  Redis → source). Until Redis is configured there is nothing to keep
  alive on the Upstash side.

**How often:** at least every **6 days** for Supabase (inside the
7-day pause window) and every **29 days** for Upstash — in practice
one scheduled run **daily** (or weekly at minimum) covers both, and
daily traffic from real listeners already counts.

**How (when built):** a cron that loads the home page headlessly (the
existing `mobile-verify/` scripts already do this shape) or a tiny
scheduled Edge Function — NOT a third-party uptime service, and NOT a
ping that writes data (no play events, no writes of any kind).

## Automated deploy (deploy.yml) — added 1.2.4
Actions -> **Deploy production** (manual). It waits for approval in the
`production` GitHub Environment (set *Required reviewers* there, otherwise
there is no gate), runs the full pre-deploy gate, deploys with wrangler,
then `scripts/smoke-test.mjs` checks the live URL (shell, version.json commit
== deployed commit, service worker, JS asset, CSP/HSTS). If the smoke test
fails the workflow rolls Pages back to the deployment that was live before
(Cloudflare Pages rollback API). Edge Function secrets are NOT rolled back —
see "Tigris audio rollback". Not yet run end to end: watch the first run.
Manual rollback is unchanged (Pages dashboard -> Deployments -> Rollback).

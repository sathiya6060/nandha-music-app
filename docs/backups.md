# Nandha Music — Backups + disaster recovery (item #7, 29 Nov 2026)

**Status: the code/config side is done. The account signup is a
morning step — see "Morning steps (BLOCKED)" below.**

Until 29 Nov 2026 this project had **no backups at all**: Supabase
Free gives no automated backups, and nobody had exported anything.
If the Supabase project were deleted or corrupted, the tracks,
playlists, likes, play counts, user accounts and uploaded audio would
be gone. This doc is the free-tier fix for that. Nothing here costs
money and nothing here enables a paid feature.

## RPO / RTO — stated plainly

| | Free tier (this doc) |
| --- | --- |
| **RPO (how much data we can lose)** | **Up to 7 days.** ReviveDB Free backs up weekly, so anything created since the last weekly backup is lost in a disaster. A track published on Monday and a disaster on Sunday loses that track's DB row (its audio file may survive separately — see Storage). Say so to the user, don't soften it. |
| **RTO (how long to get the site back)** | **~2–4 hours** for a rehearsed restore (see `docs/rollback.md`, "Full restore drill"). First time, allow a full day: the drill has never been run end-to-end yet. |
| **What a paid plan would buy** | Supabase Pro ($25/mo, price to confirm at signup) adds daily backups kept 7 days → RPO 1 day. Point-in-time recovery (PITR) is a further paid add-on on top of Pro. **Do NOT enable either without the user's explicit say-so** — standing rule: free only ("pay pandra mari na vadam — free irundha mattum pannalam", 29 Nov 2026). |

## What is backed up, and by what

| Data | Mechanism | Where it lives |
| --- | --- | --- |
| Postgres DB incl. `auth` schema (tracks, albums, playlists, liked_tracks, play_events, profiles, user_roles) | **ReviveDB Free** — weekly, automatic | ReviveDB (outside Supabase); 3 rolling recovery points |
| Storage files (`audio`, `covers`, `previews` buckets) | **ReviveDB Free** (includes Storage files) + `scripts/backup-storage.mjs` inventory (see § Storage) | ReviveDB + local inventory JSON in `backups/` (never committed) |
| Edge Function bundles | **ReviveDB Free** (stores function bundles) + GitHub (source of truth — redeploy from `supabase/functions/`) | ReviveDB + repo |
| App code + config docs | GitHub (`sathiya6060/nandha-music-app`, main) | GitHub |
| Edge Function secrets (names only — never values) | Documented in `docs/setup.md` §4; re-entered by hand after a rebuild | This repo (names), Supabase dashboard (values) |

What ReviveDB Free covers (verified 29 Nov 2026 at
https://revivedb.dev and https://freetier.wiki/services/revivedb/):
one personal project, **weekly backups, 3 rolling recovery points,
500 MB database + 500 MB Storage**, no card required. It connects
via Supabase OAuth (no production DB password handed over), uses a
short-lived read-only role, includes the `auth` schema (user IDs,
identities and password hashes unchanged), and **restore-tests every
database backup** into an isolated Postgres before counting it as
verified. Backups that would exceed the plan limits are skipped with
a notification — so a skipped backup is a visible event, not a silent
gap. Check the current limits on https://revivedb.dev at signup;
free-tier terms change.

What ReviveDB does NOT do: it is not point-in-time recovery (weekly
points only), and it does not replace the restore drill in
`docs/rollback.md` — a backup nobody has restored is a hope, not a
backup.

## Morning steps (BLOCKED — needs the user / a browser session)

These cannot be done from this VM. Do them in the morning, in order:

1. **Sign up at https://revivedb.dev** (free plan, no card).
   Connect the Supabase project `nandha-music` via Supabase OAuth
   when ReviveDB asks — do NOT paste the production database
   password anywhere; OAuth is the supported path.
2. **Confirm the first backup ran.** In the ReviveDB dashboard the
   first recovery point should appear as verified (restore-tested).
   If it shows skipped/failed, check the size limits above — the DB
   is far under 500 MB today, so a failure means something else.
3. **Check the weekly schedule is on** (weekly, 3 recovery points
   retained) and note the day/time of the run.
4. **Record the result** in `docs/rollback.md` (deployment/backup
   log) and in MEMORY.md: date of first verified backup + schedule.
5. **Run the first storage inventory** (below) and keep the JSON in
   `backups/` on the machine that ran it.

## Storage — bucket inventory + keeping actual copies

ReviveDB backs up Storage files, but an inventory you can read
without logging into a third party is worth having, and it is the
only way to notice a missing file before a disaster.

### Inventory script (read-only, tested)

```bash
# Dry run first — prints the plan, makes ZERO network calls, writes nothing.
SUPABASE_URL='https://<ref>.supabase.co' \
SUPABASE_SERVICE_ROLE_KEY='<service_role key>' \
  node scripts/backup-storage.mjs --dry-run

# Live inventory — lists audio/covers/previews, writes one JSON file.
SUPABASE_URL='https://<ref>.supabase.co' \
SUPABASE_SERVICE_ROLE_KEY='<service_role key>' \
  node scripts/backup-storage.mjs --live
# → backups/storage-inventory-YYYY-MM-DD.json (git-ignored, never committed)
```

Rules the script enforces (see `src/lib/backupStorage.js` and its
vitest suite — 15 tests prove them):

- **Refuses to run without both env vars** (exit 1, names the
  missing vars, never prints a value).
- **Read-only by construction.** The only request it can build is
  `POST /storage/v1/object/list/<bucket>` — Supabase's list API
  (a read, despite the POST; there is no GET list API). Every
  request passes `assertReadOnlyRequest` before it is sent; a
  DELETE/PUT/upload/remove request can never be built.
- **The service_role key is required** because the `audio` bucket
  is private — the anon key cannot list it. The key travels only as
  an `Authorization` header, never in a URL or a log.
- **A missing bucket is recorded, not fatal.** `previews` exists
  live since 29 Nov 2026 (PR #20 dashboard step) but is not in main
  yet; on a fresh project it is simply absent.
- **Dry-run makes zero network calls** — proven by a throwing-mock
  test. `--live` still only lists; it never downloads.

The inventory JSON is **not the files themselves** — it is a list of
names + sizes. To keep actual copies of the audio/covers, download
the objects: Supabase dashboard → Storage → bucket → download, or
`supabase storage` CLI. Keep one copy off the machine that runs the
app (the `backups/` folder is local-only by design). Re-run the
inventory weekly, after the ReviveDB backup, and diff it against the
previous one — a shrinking inventory is the early warning.

Tigris audio note (7 Dec 2026): private bucket `nandha-music-audio`
is not covered by the Supabase/ReviveDB storage inventory above.
Keep verified local originals/previews and record Tigris object
key/size/SHA-256 inventory after sync; do not delete Supabase audio
until required-mode Tigris playback is proven and cleanup is
separately approved.

## Migration dry-run on staging before prod

Never apply a new migration straight to production. The procedure:

1. **Staging project** — setup is item #8's docs (`docs/staging.md`,
   in progress separately). Do NOT create a staging project from
   this task; reference that doc when it lands.
2. **Seed staging from the latest backup** — restore the newest
   ReviveDB recovery point into the staging project (or into a fresh
   empty project), so staging holds prod-like data.
3. **Apply the new migration(s) to staging first**, in numeric
   order (`001` → `010` today; `011` once PR #20 merges), via the
   SQL Editor. Watch for errors; `001`/`003` are **not idempotent**
   — never re-run them on a database that already has them.
4. **Run the smoke list** (same list as the restore drill in
   `docs/rollback.md`): Home loads real tracks, a track plays, admin
   login works, `/version.json` matches the build.
5. **Only then apply to prod**, same order, same SQL, then
   re-verify live. If staging breaks, fix the migration in the repo
   and repeat — never "fix it live" on prod.

## Scheduled backup reminder / check

A backup nobody checks rots. The mechanism is a weekly GitHub
Actions workflow, `.github/workflows/backup-reminder.yml`:

- **Every Monday 03:30 UTC** (~09:00 IST) it opens a reminder issue
  ("Weekly backup check") if no open issue with that title already
  exists — the issue is the checklist: ReviveDB recovery point
  verified this week? Storage inventory re-run? Any skipped-backup
  notification? Close it when done.
- It uses only the built-in `GITHUB_TOKEN` — **no secrets needed**,
  free on this public repo.

**⚠️ BLOCKED — needs the web UI.** Workflow files (`.github/`) cannot
be pushed with this token (403 on push). The workflow file is written
in this PR's branch workspace but could NOT be pushed, so it is NOT
in the PR. Its full content is in the PR body — add it via the
GitHub web UI: repo → `.github/workflows/backup-reminder.yml` →
"Add file". Until that is done, the reminder is a manual Monday
check, not an automated one.

## Backup verification (monthly restore drill)

Once a month, or after any migration / bucket change:

1. Pick the newest ReviveDB recovery point.
2. Restore it into the **staging/empty project** (never over prod).
3. Run the restore-drill smoke list in `docs/rollback.md`.
4. Log the result (date, recovery point, pass/fail) in
   `docs/rollback.md`. A drill that fails is a P0 — fix it before
   any feature work.

## What is deliberately NOT in this change

- **No PITR, no Pro upgrade, no paid add-on.** Free tier only.
- **No staging project created** (item #8 owns that).
- **No production deploy.** Docs + script + tests only; the live
  site is untouched.
- **No secrets committed.** The inventory script reads env vars;
  `backups/` is git-ignored; `.env` stays out of the repo.

## Restore drill log (proof that a backup restores)
Run `bash scripts/restore-drill.sh <backup file>` against a THROWAWAY local
Postgres (never Supabase). It restores the file, lists row counts for the core
tables and prints a `DRILL OK` line — paste that line here. The script is
self-tested against a pg_dump of the migrated schema, but **no real ReviveDB
backup has been drilled yet**; until a line below exists, the backup is
untested.

| Date | Source backup | Result line |
|---|---|---|
| (not yet run) | | |

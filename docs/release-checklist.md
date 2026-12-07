# Nandha Music — Release Checklist

The exact release process for the Nandha Music app. Follow it in order,
every time. A release is: pre-deploy gates green → Supabase changes
(migrations / Edge Functions, only if the release needs them) → Pages
deploy via wrangler → post-deploy smoke list green → record the deploy.

Current state (29 Nov 2026, 01:09 IST):

| Item | Value |
| --- | --- |
| Repo | `github.com/sathiya6060/nandha-music-app`, branch `main` |
| Main head | `101c2074` (PR #19 merged) |
| Live site | `https://nandhamusic.pages.dev` |
| Live build | `mx0t7x3u-d74cc493` (built 28 Nov 2026 19:35 UTC) |
| Cloudflare Pages project | `nandhamusic` |
| Supabase project ref | `qldhyzgpxuzpsymongvf` — dashboard: `https://supabase.com/dashboard/project/qldhyzgpxuzpsymongvf` |
| Migrations applied live | `001`–`010` |
| Edge Functions live | `get-audio-url`, `redis-cache`, `delete-account` |
| Admin | `officialnandhamusic@gmail.com` only (via `is_admin()` RPC) |

Related docs: `docs/setup.md` (first-time setup, migration order,
dashboard steps), `docs/rollback.md` (rollback + known-good deployments),
`docs/architecture.md` (frozen architecture baseline).

## 0. Before you start — the fresh-directory + `.env` rule

This rule exists because it broke production once (29 Nov 2026, 01:03 IST):
a build from a fresh copy **without** `.env` shipped a bundle with no
Supabase config — Home showed "Couldn't load the music" and `/login`
showed "Configuration error — sign-in unavailable". Vite embeds `VITE_*`
variables into the bundle **at build time, from `.env`**; there is no
runtime fallback.

1. **Never build/deploy from `~/workspace/nandha-music-app` if it holds
   unmerged PR code.** Extract a fresh `main.zip`
   (`https://github.com/sathiya6060/nandha-music-app/archive/refs/heads/main.zip`)
   into a clean directory and verify it is main (e.g.
   `supabase/functions/redis-cache/index.ts` contains
   `isAuthenticatedCaller`).
2. **Copy `.env` into the fresh directory BEFORE any build:**
   `cp ~/workspace/nandha-music-app/.env ./.env`
   Never print `.env` contents, never commit it (it is gitignored).
3. Reuse `node_modules` by copying it from the working copy if present,
   otherwise `npm ci --ignore-scripts`.
4. Never deploy from a directory whose git state / branch you have not
   verified. Work on a branch off `main`, open a PR, wait for CI green —
   merge only on the user's go-ahead (see §5).

## 1. Pre-deploy gates — all must pass, in this order

Run from the repo root, **UNPIPED**:

```bash
bash scripts/pre-deploy-check.sh
```

- **Never pipe it through `tail` / `grep` / `| head`.** A pipeline's exit
  status is the last command's (0), so a failing lint/tests/build is
  masked and the `&&` chain deploys the STALE `dist/`. This happened
  27 Nov 2026: pre-deploy-check failed at oxlint but the deploy ran
  anyway and re-uploaded the old build.
- What it runs (`scripts/pre-deploy-check.sh`, `set -euo pipefail`):
  1. **Lint** — `./node_modules/.bin/oxlint --max-warnings 40`
     (cap in `docs/lint-baseline.md`; 35 warnings as of 29 Nov 2026).
     Over the cap = stop, fix the code, do not raise the cap silently.
  2. **Tests** — `npm test` (vitest run; 407 tests as of PR #19).
  3. **Build** — `npm run build` (vite; `prebuild` runs
     `scripts/write-version.mjs` first, which writes a fresh `buildId`
     into `src/version.json` + `public/version.json` on EVERY build —
     that is how the live build is identified afterwards).
- Any step failing stops the deploy. Fix the code; never skip a gate.

Then verify the built bundle actually has the Supabase config
(the §0 failure, caught here instead of in production):

```bash
grep -r "qldhyzgpxuzpsymongvf" dist/assets/*.js | wc -l   # must be > 0
```

Then verify `dist/` contains the files that are NOT in version control
but ARE served live (see `docs/setup.md` §6 — wrangler uploads whatever
is in local `dist/`, so a file missing locally is lost from the deploy):

```bash
ls dist/assets/nandha-lockup.png dist/assets/nandha-logo.png \
   dist/assets/nandha-og.jpg dist/assets/vaazhvinil-cover-800.webp \
   dist/assets/vaazhvinil-cover.jpg dist/assets/vaazhvinil-orumurayenum.mp3 \
   dist/version.json dist/_headers
```

- `dist/assets/vaazhvinil-orumurayenum.mp3` is the deliberate **1-second
  silent mp3** — do NOT delete it; it keeps the old public URL for that
  path harmless. If it is missing from `dist/`, stop and restore it
  from the working copy before deploying.
- `dist/version.json` must exist and carry the fresh `buildId` from this
  build (`cat dist/version.json`).

## 2. Supabase Edge Functions — Dashboard only

There is **no Supabase CLI / token on this VM**, so Edge Functions are
deployed by pasting the file in the Supabase Dashboard — never by
hand-rolling API calls, and never by touching secrets.

1. Dashboard → project `qldhyzgpxuzpsymongvf` → Edge Functions →
   select the function → **Deploy new version** → paste the full
   contents of the matching file from `supabase/functions/<name>/index.ts`.
2. Leave **Verify JWT ON** for all three functions. Do not turn it off
   for any of them.
3. **Never touch secrets.** `SUPABASE_URL` / `SUPABASE_ANON_KEY` /
   `SUPABASE_SERVICE_ROLE_KEY` are auto-injected. `redis-cache` needs
   the two `UPSTASH_REDIS_REST_*` secrets already set in the dashboard
   (full-access token, server-side only — it must NOT be rotated to
   read-only; the Edge Function needs it to write the Home cache).
   Do NOT re-add the retired `SERVICE_ROLE_KEY` name for
   `delete-account`.
4. Deploy a function **only after its code change is merged** (or, for a
   preview-only check, against a preview deployment) — deploying new
   function code against the old frontend, or vice versa, can break
   live playback. `get-audio-url` especially: redeploy it only after
   the matching frontend change is live, or guests lose audio.
5. Current per-function behaviour to preserve:
   - `get-audio-url` — checks the DB (track exists AND
     `status='published'`); guest preview-only signed URL (30 s),
     signed-in full song (60 s), Admin/artist exact-key Tigris upload.
     Verify Tigris secrets/mode/CORS and fallback before required mode.
   - `redis-cache` — accepts only the exact home key
     `nandha:nandha-cache-v1:home`, schema-validates SET values, and
     (PR #19) requires a verified user JWT for SET/DEL — anonymous
     SET/DEL must return 401. Reads go direct browser → Upstash,
     never through the function.
   - `delete-account` — Verify JWT ON; no manual secret.

Verify after a function deploy with `curl` against the live function
(e.g. anonymous SET to `redis-cache` → 401; anonymous GET of a
published track preview via `get-audio-url` → preview-only signed URL;
anonymous full-song mint → 401).

## 3. Database migrations — Dashboard SQL Editor, in order

1. Supabase Dashboard → project `qldhyzgpxuzpsymongvf` → SQL Editor →
   paste the file, run it, confirm success.
2. Apply **only NEW numbered files, in numeric order** (`011`, `012`, …).
   Never edit an already-applied migration, never re-run one.
   - `001_schema.sql` and `003_user_library.sql` are **not idempotent**
     — re-running them errors. `004`'s backfill must not be re-run
     live without cause.
   - `005`/`006` are idempotent (drop-before-create); verify after
     applying with the queries at the bottom of each file.
3. Applied live as of this writing: `001`–`010`. Migration `011`
   (previews bucket, PR #20) was applied live via the Dashboard but is
   **not yet merged to `main`** — do not re-apply it, and do not create
   a second `011`.
4. After applying, verify with the checks in the file header / footer
   (policy lists, table/column presence) before deploying the frontend
   that depends on it.

## 4. Pages deploy — wrangler ONLY

```bash
python3 ~/workspace/custom-connectors/custom.cloudflare/bin/pages_deploy.py
```

- This runs `npx -y wrangler@4 pages deploy <dist> --project-name
  nandhamusic --branch main`. The token reaches wrangler through the
  authd surrogate — it is never printed or logged.
- **Never use `pages_deploy_direct.py`** (the old direct-upload script)
  or any hand-rolled upload: it uploads `_headers` as a plain file and
  NEVER applies it — live headers stayed `max-age=0` and the security
  headers never appeared. Only wrangler applies `public/_headers` as
  deployment config.
- `wrangler.toml` pins the project name (`nandhamusic`); the script's
  CLI flags always win over it.
- **Preview deploy (verification only):** a wrangler `--branch`
  preview deploy is allowed to verify a build before production.
  Production deploy is the script above, `--branch main`, only after
  the PR is merged and CI is green.
- **Do NOT deploy on a failing gate.** If `pre-deploy-check.sh` failed,
  the `dist/` on disk is stale — deploying it re-ships the old build.

## 5. Post-deploy smoke list — verify live before calling it done

Run these against `https://nandhamusic.pages.dev` after every deploy.
A "deploy success" line alone does NOT prove the new code is live.

```bash
# 1. Build id changed (compare with the buildId from this build)
curl -s https://nandhamusic.pages.dev/version.json
#    -> {"buildId": "<new buildId>", "builtAt": "..."} — must differ
#       from the previous live buildId (was mx0t7x3u-d74cc493).

# 2. Security + cache headers live
curl -sI https://nandhamusic.pages.dev/ | grep -i \
  -e strict-transport-security -e content-security-policy \
  -e x-frame-options -e x-content-type-options -e cache-control
#    -> HSTS max-age=63072000; includeSubDomains; preload
#    -> CSP default-src 'self'; ... frame-ancestors 'none'
#    -> X-Frame-Options: DENY, X-Content-Type-Options: nosniff
#    -> Cache-Control: no-cache on / and /version.json
curl -sI https://nandhamusic.pages.dev/assets/<hashed>.js \
  | grep -i cache-control
#    -> public, max-age=31536000, immutable

# 3. Home loads with real tracks
curl -s -o /dev/null -w "%{http_code}\n" https://nandhamusic.pages.dev/
#    -> 200, and the rendered Home shows the published tracks
#       (Malaiyoram, Marakka, Vaazhvinil, …) — NOT "Couldn't load the
#       music" and NOT "Fallback demo data" / any "demo" wording.
```

Then in a real browser (390px + desktop):

4. **Home** — published tracks render with covers; no demo/fallback
   wording anywhere.
5. **Guest 5s preview** — signed out, press Play on a track: it plays
   ~5 seconds, stops, and shows the banner
   "Preview ended — sign in to hear the full song". Seeking past 5s
   clamps back to 5s.
6. **Sign-in works** — `/login` shows enabled fields (not
   "Configuration error — sign-in unavailable"); signing in as
   `officialnandhamusic@gmail.com` works and unlocks full songs.
7. **Admin edit refreshes Home** — as admin, edit a track (e.g. change
   a title), save, reload Home: the change is visible (Home cache
   invalidated via `redis-cache`).
8. **No console errors** on Home / track page / login; the "New version
   available — Refresh" banner appears only when a newer build exists.

If any smoke item fails: stop, diagnose, and roll back if the site is
broken for users (see §6) — do not leave a broken build live while
investigating.

## 6. Rollback

Cloudflare Pages keeps every deployment — a bad deploy is never
destructive. See `docs/rollback.md` for the full procedure:

- **Option A (fastest, no rebuild):** Cloudflare dashboard →
  Workers & Pages → `nandhamusic` → Deployments → last good
  deployment → Rollback to deployment. Then re-run the §5 smoke list
  and confirm `/version.json` shows the rolled-back `buildId`.
- **Option B:** rebuild the previous known-good source and redeploy
  with the §4 script.
- Rollback restores the frontend build only — it does NOT undo Supabase
  data changes, admin edits, or a bad migration. Those are undone in
  the admin panel / Supabase dashboard, not by redeploying.

## 7. Record the deploy

After a green smoke list, record it in both places:

1. `docs/rollback.md` — append a row to the deployment table
   (deployment id, date IST, build id, what shipped).
2. `MEMORY.md` — same facts, plus any gate result worth remembering
   (lint count, test count, smoke outcome).

## Never-do list

- Never pipe `pre-deploy-check.sh` through `tail`/`grep` (masks failures).
- Never deploy via the direct-upload script (loses `_headers`).
- Never build/deploy from a fresh directory without copying `.env` in first.
- Never commit `.env`, never print a secret value, never put a
  full-access token in a `VITE_*` variable (it is baked into the public
  JS bundle — the browser Upstash token must be read-only).
- Never re-run or edit an applied migration; never re-add the retired
  `SERVICE_ROLE_KEY` secret; never turn Verify JWT off.
- Never push directly to `main` — branch → PR → CodeRabbit review →
  fix real findings → merge → deploy → live-verify → report.
- Free tier only, always. No new infra or service without the user's say-so.

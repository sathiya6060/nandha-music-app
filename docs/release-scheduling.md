# Release scheduling, preview links, artist self-service, royalties (item 17)

Shipped on branch `item17/release-scheduling` (PR to be opened — NOT
merged yet; the earlier draft of this doc wrongly said PR #21, which
is item 01's release-checklist PR).
Do NOT treat this as live until the morning steps below are done:
the code is defensive when migration 013 is not applied yet (preview
and review calls fail loudly, never silently), but the features only
work once 013 is applied and the Edge Function is deployed.

## What shipped

- **Release scheduling that actually publishes** — tracks already had
  `status = 'scheduled'` + `scheduled_at` / `release_date`. The new
  Edge Function `publish-scheduled` flips every due scheduled track
  to `published` in one UPDATE (due = `scheduled_at <= now()`, or no
  `scheduled_at` and `release_date <= today`). Admin-only: anonymous
  callers get 401, signed-in non-admins 403 (is_admin() RPC with the
  caller's own JWT; Verify JWT stays ON). The Home Redis cache is
  not invalidated by the function — it self-expires in 600 s, so a
  newly published track appears on Home within 10 minutes.
  "Publish due now" button in /admin/tracks is the manual trigger.
- **Draft preview links** — /admin/tracks (draft/scheduled rows) and
  /submit (own drafts) mint a signed 7-day link
  `/track/<slug>?preview=<token>`. The token is a random uuid in
  `track_preview_tokens`, validated server-side by the SECURITY
  DEFINER RPC `validate_preview_token()`; an unknown/expired token
  shows "Preview link expired", never the draft. Play is disabled
  in preview mode (audio mints require published).
- **Artist self-service** — /submit: a signed-in artist (an artists
  row with `owner_id` = the user, linked by the admin) submits title
  + genre + mp3 (+ optional cover) into the review queue. Audio
  uploads go to `audio/submissions/<uid>/<slug>.mp3` (artists cannot
  write the live audio paths). /admin/review approves — the approve
  relocates the audio to `audio/<slug>.mp3` first, then marks the
  track approved (still a draft until the admin publishes it) — or
  rejects with a note the artist sees on /submit. A non-admin can
  never self-publish or self-approve: the `tracks_review_guard`
  trigger enforces draft + pending server-side.
- **Royalties / plays CSV** — /admin/royalties: play_events per
  track inside a date range (default last 30 days), per-artist
  filter, CSV download (`track_id,slug,title,artist,plays,from,to`).
- **Share cards + deep links** — Track pages already set OG/Twitter
  meta; item 17 adds a Copy link button (canonical
  `https://nandhamusic.pages.dev/track/<slug>`, Web Share with
  clipboard fallback).
- **404-safe slugs** — renaming a track records the old slug in
  `slug_redirects` (trigger); /track/<old-slug> resolves to the
  track and canonicalises the URL to the current slug instead of
  404ing. Uuid ids also canonicalise to the slug.

## Morning steps (do in this order)

### 1. Apply migration 013 (Supabase SQL Editor)

Paste `supabase/migrations/013_release_scheduling.sql` and run it.
Verify with the queries at the bottom of the file (expect: 0 pending
reviews, 0 redirects, 0 preview tokens). Idempotent — re-running is
safe.

### 2. Deploy the `publish-scheduled` Edge Function (dashboard)

Supabase dashboard → Edge Functions → "Create a new function", name
`publish-scheduled`, paste `supabase/functions/publish-scheduled/index.ts`,
Deploy. Leave **"Verify JWT" ON** (default). No extra secrets: the
function only needs the auto-injected `SUPABASE_URL`,
`SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`.
Verify (as the admin, in the browser console or curl with the
admin's session JWT):
`POST https://<project-ref>.supabase.co/functions/v1/publish-scheduled`
with `Authorization: Bearer <admin JWT>` → `{ ok: true, published: [], count: 0 }`
when nothing is due. Anonymous (no header) → 401; a signed-in
non-admin → 403.

### 3. Add the hourly cron (GitHub Actions)

The GitHub token used by the agent cannot push workflow files, so
this file was NOT committed — add it via the GitHub web UI at
`.github/workflows/publish-scheduled.yml` (repo → Add file →
Create new file), with exactly this content:

```yaml
# Nandha Music — publish due scheduled tracks (item 17, 29 Nov 2026).
# pg_cron is Pro-gated, so the schedule lives here (free): hourly,
# calls the publish-scheduled Edge Function as the admin. The admin
# JWT is a repository secret, never committed.
#   SUPABASE_PROJECT_REF — e.g. abcdefghijklm (from the Supabase URL)
#   SCHEDULER_ADMIN_JWT  — a session JWT for officialnandhamusic@gmail.com
#     (Supabase Auth issues short-lived JWTs: mint a fresh one from a
#     signed-in admin session and rotate the secret when it expires;
#     a 401/403 in the run log means the secret needs rotating).
#   The function itself enforces admin-only, so a leaked/expired
#   secret can only fail the run, never publish as a non-admin.
name: Publish scheduled tracks

on:
  schedule:
    - cron: '5 * * * *'
  workflow_dispatch:

permissions:
  contents: read

jobs:
  publish:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - name: Publish due tracks
        run: |
          code=$(curl -s -o /tmp/publish.json -w '%{http_code}' \
            -X POST "https://${{ secrets.SUPABASE_PROJECT_REF }}.supabase.co/functions/v1/publish-scheduled" \
            -H "Authorization: Bearer ${{ secrets.SCHEDULER_ADMIN_JWT }}" \
            -H "Content-Type: application/json" \
            -d '{}')
          echo "HTTP $code"; cat /tmp/publish.json
          test "$code" = "200"
```

After adding it: Actions → "Publish scheduled tracks" → Run
workflow → expect HTTP 200 with `{ ok: true, ... }`. The hourly
run then flips due tracks on its own. (A longer-lived alternative
is a service-account JWT minted for a dedicated admin user; that
needs the user's call — the secret above is the free, no-new-infra
path.)

### 4. Smoke-test live (after deploy)

- Schedule a test: in /admin, set a draft's status to scheduled
  with scheduled_at 2 minutes in the future, wait, run the workflow
  manually (or "Publish due now") → track becomes published on Home.
- Rename a published track's slug in /admin/tracks → old URL still
  opens the track (redirects to the new slug).
- Draft preview: copy a preview link from /admin/tracks, open it
  in a private window → track page renders with the "Draft preview"
  banner, Play disabled; the same URL with a wrong token shows
  "Preview link expired".
- /submit: sign in as an artist user → submit a track → it appears
  in /admin/review → approve → audio plays after publishing.
- /admin/royalties: pick a range → CSV downloads with one row per
  played track.

## Rollback

- Function: delete `publish-scheduled` in the dashboard (or set the
  workflow file's cron to never run) — scheduled tracks simply stay
  scheduled; nothing auto-publishes.
- Migration 013: columns/tables are additive; dropping them is a
  manual SQL step — do NOT drop `review_status` while rows are
  pending (approve/reject them first).
- Code: revert the PR; the app works without 013 (preview/review
  calls fail loudly, the scheduler button reports failure).

## Tests

- Vitest: `src/lib/__tests__/releaseScheduling.test.js` (scheduler
  due-rule with mocked time, preview expiry, slug lookup,
  submission validation), `royalties.test.js` (aggregation + CSV),
  `previewToken.test.js`, `scheduledPublish.test.js`,
  `artistSubmit.test.js` (submit → approve/reject incl. audio move),
  `slugRedirect.test.js` (fetchTrack follows redirects).
- Deno: `supabase/functions/publish-scheduled/index.test.ts` —
  run `deno test --no-check --allow-env --allow-net
  supabase/functions/publish-scheduled/index.test.ts` (8 tests;
  --no-check is needed because Deno 2.x type-checks against the
  repo package.json and fails resolving npm:@types/node).
- E2E: `e2e/release-scheduling.spec.js` (guest /submit prompt,
  /admin redirects, copy-link button, expired preview state).


## Update 1.2.3/1.2.4 — cron path (supersedes the admin-JWT workflow above)
`.github/workflows/publish-scheduled.yml` runs every 5 minutes and calls
`publish-scheduled` with the project anon key plus the `x-cron-secret`
header (must equal the `CRON_SECRET` Edge Function secret, 24+ chars). No
admin JWT is stored in GitHub. Needs repo secrets `SUPABASE_URL`,
`SUPABASE_ANON_KEY`, `CRON_SECRET`. A failed run emails the repo owner;
GitHub disables scheduled workflows after 60 days without repo activity.
Each cron publish writes a `scheduled_publish` row to `security_events`.

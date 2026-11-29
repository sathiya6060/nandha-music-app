# Admin authorisation audit — item #14 (29 Nov 2026)

Every admin path in the app, its server-side enforcement, and the
test that proves a non-admin cannot use it. The UI gate (email
allowlist fallback in `src/lib/auth.jsx`, `/admin` redirect in
`src/lib/adminGate.js`) is routing only — it never grants anything.
The database / Edge Function is the authority on every row below.

## Audit matrix

| # | Admin path | Server-side enforcement | Non-admin result | Test |
|---|---|---|---|---|
| A1 | `is_admin()` RPC (client calls once per session) | `SECURITY DEFINER`, reads `user_roles`; `search_path` pinned by 005 | `false` | `src/lib/__tests__/auth.test.js` (existing) |
| A2 | tracks / albums / artists / lyrics / playlists / playlist_tracks writes | RLS `admin all` policies on `is_admin()` (001) + per-operation artist policies with `WITH CHECK` (005); client verifies rows-affected (supabaseAdmin C3) | 0 rows / RLS error, UI reports failure, never fake success | `src/lib/__tests__/supabaseAdmin.test.js` C3 |
| A3 | Publish / set `plays` | Artist policies allow only `draft`/`scheduled` (005); `trg_tracks_no_plays_change` forbids non-admin `plays` changes (005) | RLS / trigger error | 005 policies + C3 tests |
| A4 | `profiles.role` change (privilege lift) | Owner-update policy + `trg_profiles_no_role_change` (005) | Trigger error `profiles.role may only be changed by an admin` | 005 trigger; live check (morning) |
| A5 | `profiles.blocked` change (self-unblock) | **GAP G1, fixed in 012:** `trg_profiles_no_blocked_change` forbids non-admin `blocked` changes. Before 012 a blocked user could `update profiles set blocked=false` on their own row and defeat the block. | Trigger error `profiles.blocked may only be changed by an admin` | `src/lib/__tests__/migration012.test.js` (G1); live check (morning) |
| A6 | `user_roles` read/write | `user_roles: admin all` policy (001) — only admins | 0 rows / RLS error | 001 policy |
| A7 | `admin_list_users()` RPC | `SECURITY DEFINER`, `is_admin()` checked inside, `authenticated`-only grant (007) | `42501 not_admin` | 007; live check (morning) |
| A8 | `admin_set_user()` RPC (role/block) | Same as A7; validates role enum; syncs `user_roles` + `profiles` | `42501 not_admin` | 007; live check (morning) |
| A9 | `is_blocked()` RPC | `SECURITY DEFINER`, answers only about the caller (`auth.uid()`) | N/A — caller-scoped by design | `auth.test.js` (existing) |
| A10 | `liked_tracks` / `followed_artists` admin reads | `admin read` policies on `is_admin()` (008) | 0 rows | 008 policies |
| A11 | Storage `audio` (private) / `covers` (public) writes | Bucket policies on `is_admin()` (006) | 403 storage-RLS | 006 policies |
| A12 | `play_events` insert | `user_id = auth.uid()` + `count <= 1` (010) | RLS error | 010 policy |
| A13 | `get-audio-url` Edge Function | DB gate: track must be `published` and the file must match a stored audio path (service_role query); anon gets a 5s signed URL, signed-in users longer | 403 `track_not_allowed` for drafts | `e2e/guest.spec.js` (existing) |
| A14 | `redis-cache` SET | Verified-user JWT (role `authenticated`, PR #19) + strict home-key allowlist + schema validation | 401 anon; 403 wrong key | `supabase/functions/redis-cache/index.test.ts` (Deno) |
| A15 | `redis-cache` DEL | **GAP G2, fixed in item #14:** DEL now additionally requires an admin (`user_roles` row checked server-side via PostgREST with the service_role key). Before, ANY signed-in user could delete the home key (minor cache-DoS). SET stays at the verified-user bar — the home cache is populated by whoever loads Home first. | 401 anon; 403 `admin_only` non-admin; 500 when Supabase env missing | `supabase/functions/redis-cache/index.test.ts` (Deno, new tests) |
| A16 | `delete-account` Edge Function | Own-user only: `auth.getUser()` from the verified JWT, never the body | Another user's rows untouched | `src/lib/__tests__/deleteAccount.test.js` (existing) |
| A17 | `admin_audit_log` read | RLS `admin read` on `is_admin()` (012); `authenticated` SELECT grant only | 0 rows / RLS error | `migration012.test.js`; live check (morning) |
| A18 | `admin_audit_log` write | **No insert/update/delete policy at all** — writes only via `log_admin_action()` (012, `SECURITY DEFINER`, `is_admin()` inside, actor derived from `auth.uid()` + `auth.users`) | Direct insert fails; RPC raises `42501 not_admin` | `migration012.test.js`; live check (morning) |
| A19 | Site Settings | localStorage-only, no server path (no DB table) | N/A — nothing shared | — |

## Gaps found and fixed in this PR

- **G1 (medium) — blocked self-unblock.** The 005 owner-update
  policy on `profiles` lets a user update any column except `role`
  (guarded by trigger). A blocked user could clear their own
  `blocked` flag via PostgREST and sign in again. Fixed by
  `trg_profiles_no_blocked_change` in `012_audit_log.sql`.
  `admin_set_user()` still works: it runs `SECURITY DEFINER` but
  `auth.uid()` inside the trigger is still the admin caller's JWT.
- **G2 (low) — redis-cache DEL by any signed-in user.** DEL is cache
  invalidation, an admin operation called only by
  `invalidateCatalog()` after admin writes. It now requires an admin
  `user_roles` row (checked in the function with the service_role
  key). Non-admin DEL → 403 `admin_only`; the app treats it as a
  cache skip. SET is unchanged (documented residual: any signed-in
  user can write a schema-valid home feed; closing that would stop
  cache population on ordinary Home visits).

## Audit log (012)

- Table `admin_audit_log` (id, actor_id, actor_email, action,
  entity, entity_id, details jsonb, created_at). Action/entity are
  allowlisted by `CHECK` constraints; the client allowlists in
  `src/lib/auditLog.js` mirror them (kept in sync by
  `migration012.test.js`).
- Append-only: no UPDATE/DELETE policy or grant exists.
- Client writes are best-effort (`logAdminAction()` never throws)
  and fire after the admin write succeeds, so a log failure can
  never fail the action it records.
- Wired writes: track create/update/delete/publish, album
  create/update/delete, artist create/update/delete, playlist
  create/update/delete, lyrics update, user role/block change.
- View: `/admin/audit-log` (System group in the admin nav).

## What is NOT applied by this PR

- Migration `012_audit_log.sql` is **not applied to production**
  here — apply via the Supabase Dashboard SQL Editor in the
  morning, then run the live checks below.
- The `redis-cache` Edge Function change is **not redeployed**
  here — redeploy via the Dashboard after merge (single-file
  deploy path, as before).

## Morning live checks (need a real non-admin session)

1. Apply `012_audit_log.sql` in the Dashboard SQL Editor; run the
   verify queries in the file header.
2. As a NON-admin signed-in user: `select` from `admin_audit_log`
   → 0 rows; `select log_admin_action('track.update','track')` →
   42501; `admin_list_users()` / `admin_set_user(...)` → 42501;
   `update profiles set blocked=false where id=auth.uid()` →
   trigger error, row unchanged; `redis-cache` DEL with the
   non-admin JWT → 403 `admin_only`.
3. As the admin: do a track edit + a user role change; both appear
   in `/admin/audit-log` with the admin's email.
4. Redeploy the `redis-cache` Edge Function, then repeat check 2
   for DEL (before redeploy the old function still allows it).

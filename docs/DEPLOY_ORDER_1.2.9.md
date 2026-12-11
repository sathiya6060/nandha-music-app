# v1.2.9 — safe deploy order (do NOT run all SQL at once)

The live app (1.2.8) still SELECTs `review_note, submitted_by` on tracks
and only falls back on error 42703, not 42501. Migrations 026 (guests)
and 029 (signed-in users) revoke those columns, so running either one
while 1.2.8 is live breaks catalog reads. Run them LAST.

1. Merge the PR after CI is green.
2. SQL Editor, in order: `027` -> `028` -> `030` -> `031` -> `032` -> `034`.
   (No column revokes here; the new redis-cache needs 028's grants.)
3. Deploy the 1.2.9 frontend (Deploy production workflow).
4. Redeploy the 4 Edge Functions: get-audio-url, redis-cache,
   publish-scheduled, delete-account ("Verify JWT" ON).
5. Smoke test: guest preview, sign-in full song, admin Tracks list,
   artist Submit page, a future-dated track is hidden and gets no audio,
   upload a new MP3 track -> guest hears its 5 s preview, save Site
   Settings -> visible from another device.
6. Now run `026`, then `029`.
7. Re-check: guest and signed-in listener cannot read review notes;
   admin and the owner artist still see them (tracks_review_info RPC).

Rollback for step 6:
`grant select on table public.tracks to anon, authenticated;`

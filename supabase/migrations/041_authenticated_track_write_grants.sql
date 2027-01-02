-- 041: restore authenticated artist track writes removed by 026.
-- 026 hid internal columns (revoke all + grant select on public columns),
-- which also removed insert/update, so RLS artist policies and the review /
-- slug-hijack guard triggers (013/027/030) could never run for a signed-in
-- artist. Grant only insert/update back to authenticated: RLS still limits
-- rows to the submitter and triggers still force pending / block slug
-- hijack. Select stays column-restricted; anon and delete get nothing.
grant insert, update on public.tracks to authenticated;
grant select (submitted_by) on public.tracks to authenticated;

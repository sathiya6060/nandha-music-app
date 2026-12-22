-- FORCED-FAILURE PROOF ONLY - DO NOT MERGE (22 Dec 2026)
create policy "forced failure proof permissive update"
  on public.liked_tracks for update to authenticated using (true) with check (true);

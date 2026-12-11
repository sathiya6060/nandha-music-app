-- ============================================================================
-- Nandha Music — 029_revoke_review_columns_authenticated.test.sql
-- Run AFTER migrations 001-029. Read-only assertions (rolled back).
-- ============================================================================

begin;

do $$
declare
  v_col text;
begin
  -- #6: authenticated has no table-wide SELECT on tracks any more ...
  if has_table_privilege('authenticated', 'public.tracks', 'select') then
    raise exception 'ASSERTION FAILED: authenticated still has table SELECT on tracks';
  end if;
  -- ... and none of the internal review columns (anon neither, 026).
  foreach v_col in array array['review_note', 'submitted_by', 'reviewed_by', 'reviewed_at'] loop
    if has_column_privilege('authenticated', 'public.tracks', v_col, 'select') then
      raise exception 'ASSERTION FAILED: authenticated can SELECT tracks.%', v_col;
    end if;
    if has_column_privilege('anon', 'public.tracks', v_col, 'select') then
      raise exception 'ASSERTION FAILED: anon can SELECT tracks.%', v_col;
    end if;
  end loop;
  -- The public catalog columns stay readable.
  foreach v_col in array array[
    'id', 'slug', 'title_en', 'title_ta', 'artist_id', 'album_id', 'composer', 'lyricist',
    'genre', 'language', 'duration_sec', 'audio_128_url', 'audio_320_url', 'cover_url',
    'status', 'plays', 'release_date', 'hook_start_sec', 'hook_duration_sec',
    'description', 'story', 'scheduled_at', 'review_status', 'created_at', 'updated_at'
  ] loop
    if not has_column_privilege('authenticated', 'public.tracks', v_col, 'select') then
      raise exception 'ASSERTION FAILED: authenticated cannot SELECT tracks.%', v_col;
    end if;
  end loop;
  -- Writes are unchanged (admins + artist submit path).
  if not has_table_privilege('authenticated', 'public.tracks', 'insert')
     or not has_table_privilege('authenticated', 'public.tracks', 'update')
     or not has_table_privilege('authenticated', 'public.tracks', 'delete') then
    raise exception 'ASSERTION FAILED: authenticated lost INSERT/UPDATE/DELETE on tracks';
  end if;

  -- Batch review fields RPC is for signed-in callers only.
  if has_function_privilege('anon', 'public.tracks_review_info(uuid[])', 'execute') then
    raise exception 'ASSERTION FAILED: anon can execute tracks_review_info';
  end if;
  if not has_function_privilege('authenticated', 'public.tracks_review_info(uuid[])', 'execute') then
    raise exception 'ASSERTION FAILED: authenticated cannot execute tracks_review_info';
  end if;
  if not (select prosecdef from pg_proc
          where oid = 'public.tracks_review_info(uuid[])'::regprocedure) then
    raise exception 'ASSERTION FAILED: tracks_review_info must be SECURITY DEFINER';
  end if;
  -- No JWT (auth.uid() is null) -> no rows, never the review fields.
  if exists (
    select 1 from public.tracks_review_info(array(select t.id from public.tracks t))
  ) then
    raise exception 'ASSERTION FAILED: tracks_review_info returned rows without a caller';
  end if;
end $$;

rollback;

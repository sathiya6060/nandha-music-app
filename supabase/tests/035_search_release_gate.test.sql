begin;
do $$
begin
  if to_regprocedure('public.cleanup_search_misses()') is null then
    raise exception 'ASSERTION 035a FAILED: cleanup_search_misses missing';
  end if;
  if has_function_privilege('anon', 'public.cleanup_search_misses()', 'execute')
     or has_function_privilege('authenticated', 'public.cleanup_search_misses()', 'execute') then
    raise exception 'ASSERTION 035b FAILED: cleanup must not be client-callable';
  end if;
  if pg_get_functiondef('public.search_tracks(text,text,integer)'::regprocedure) not like '%Asia/Kolkata%' then
    raise exception 'ASSERTION 035c FAILED: search_tracks lacks IST release gate';
  end if;
  if pg_get_functiondef('public.search_suggestions(text,integer)'::regprocedure) not like '%Asia/Kolkata%' then
    raise exception 'ASSERTION 035d FAILED: search_suggestions lacks IST release gate';
  end if;
  insert into public.search_misses (query, created_at) values ('zz035 old', now() - interval '91 days'), ('zz035 new', now());
  perform public.cleanup_search_misses();
  if exists (select 1 from public.search_misses where query = 'zz035 old') then
    raise exception 'ASSERTION 035e FAILED: old search_miss not deleted';
  end if;
  if not exists (select 1 from public.search_misses where query = 'zz035 new') then
    raise exception 'ASSERTION 035f FAILED: fresh search_miss wrongly deleted';
  end if;
end $$;
rollback;

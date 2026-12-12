-- 035: future-release leak in server search + search_misses retention.
-- search_tracks/search_suggestions (014) filtered status='published'
-- only, so a future release_date/scheduled_at track leaked in search.
-- Recreated verbatim from 014 plus the IST release gate (same rule as
-- catalogMappers.isReleased / get-audio-url isReleasedRow).
-- search_misses: 90-day retention via cleanup RPC (service_role only)
-- + pg_cron daily when available + immediate purge of old rows.
-- Idempotent.

create or replace function public.search_tracks(
  p_query text,
  p_folded text default '',
  p_limit integer default 20
)
returns table (
  id uuid,
  slug text,
  title_en text,
  title_ta text,
  artist text,
  album text,
  composer text,
  genre text,
  language text,
  duration_sec integer,
  audio_128_url text,
  audio_320_url text,
  cover_url text,
  status text,
  plays bigint,
  release_date date,
  rank numeric,
  similarity real
)
language plpgsql
stable
set search_path = public
as $$
declare
  v_query text := trim(coalesce(p_query, ''));
  v_folded text := trim(coalesce(p_folded, ''));
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_tsquery tsquery;
  -- Escape ILIKE wildcards in user input: a '%' in the query must
  -- match a literal '%', not every row.
  v_query_esc text;
  v_folded_esc text;
begin
  if v_query = '' then
    return;
  end if;
  v_query_esc := replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_');
  v_folded_esc := replace(replace(replace(v_folded, '\', '\\'), '%', '\%'), '_', '\_');
  v_tsquery := plainto_tsquery('simple', v_query);

  return query
  with hay as (
    select
      t.id as track_id,
      t.slug as track_slug,
      t.title_en as t_en,
      t.title_ta as t_ta,
      t.composer as t_composer,
      t.genre as t_genre,
      t.language as t_lang,
      t.duration_sec as t_dur,
      t.audio_128_url as t_a128,
      t.audio_320_url as t_a320,
      t.cover_url as t_cover,
      t.status as t_status,
      t.plays as t_plays,
      t.release_date as t_rel,
      coalesce(a.name, '') as a_name,
      coalesce(al.title_en, '') || ' ' || coalesce(al.title_ta, '') as al_title,
      -- Raw haystack (Tamil + Latin) and Latin-only haystack.
      coalesce(t.title_en, '') || ' ' ||
      coalesce(t.title_ta, '') || ' ' ||
      coalesce(a.name, '') || ' ' ||
      coalesce(al.title_en, '') || ' ' ||
      coalesce(al.title_ta, '') || ' ' ||
      coalesce(t.composer, '') || ' ' ||
      coalesce(t.genre, '') as hay_raw,
      lower(
        coalesce(t.title_en, '') || ' ' ||
        coalesce(a.name, '') || ' ' ||
        coalesce(al.title_en, '') || ' ' ||
        coalesce(t.composer, '') || ' ' ||
        coalesce(t.genre, '')
      ) as hay_latin,
      to_tsvector(
        'simple',
        coalesce(t.title_en, '') || ' ' ||
        coalesce(t.title_ta, '') || ' ' ||
        coalesce(t.composer, '') || ' ' ||
        coalesce(t.genre, '')
      ) as vec
    from public.tracks t
    left join public.artists a on a.id = t.artist_id
    left join public.albums al on al.id = t.album_id
    where t.status = 'published'
      and (t.scheduled_at is null or t.scheduled_at <= now())
      and (t.release_date is null or t.release_date <= (now() at time zone 'Asia/Kolkata')::date)
  ),
  scored as (
    select
      h.*,
      -- Exact (100) beats transliterated (80) beats FTS/fuzzy.
      case
        when h.hay_raw ilike '%' || v_query_esc || '%' escape '\' then 100::numeric
        when v_folded <> '' and h.hay_latin ilike '%' || v_folded_esc || '%' escape '\' then 80::numeric
        else 40::numeric
          + (ts_rank(h.vec, v_tsquery) * 10)::numeric
          + (greatest(
              similarity(h.hay_raw, v_query),
              word_similarity(h.hay_raw, v_query)
            ) * 20)::numeric
      end as r,
      greatest(
        similarity(h.hay_raw, v_query),
        word_similarity(h.hay_raw, v_query)
      ) as sim,
      (h.vec @@ v_tsquery) as fts_hit
    from hay h
  )
  select
    s.track_id::uuid,
    s.track_slug::text,
    s.t_en::text,
    s.t_ta::text,
    s.a_name::text,
    s.al_title::text,
    s.t_composer::text,
    s.t_genre::text,
    s.t_lang::text,
    s.t_dur::integer,
    s.t_a128::text,
    s.t_a320::text,
    s.t_cover::text,
    s.t_status::text,
    s.t_plays::bigint,
    s.t_rel::date,
    s.r::numeric,
    s.sim::real
  from scored s
  where s.r >= 80
     or s.fts_hit
     or s.sim > 0.3
  order by s.r desc, s.t_plays desc, s.t_en asc, s.t_ta asc
  limit v_limit;
end;
$$;

-- PostgREST (anon + signed-in) may call it; RLS inside the function
-- still limits every caller to published tracks.
revoke all on function public.search_tracks(text, text, integer) from public;
grant execute on function public.search_tracks(text, text, integer) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- search_suggestions(p_query, p_limit) — empty-state suggestions.
-- First the closest trigram matches (similarity > 0.15, so a typo
-- like 'vaazhvinl' still suggests Vaazhvinil); if fewer than
-- p_limit rows qualify, top up with the most-played published
-- tracks the query did not already surface. Never returns drafts.
-- ---------------------------------------------------------------------------
-- Single SQL statement: similar rows first (ord 0), then the
-- most-played tracks the query did not already surface (ord 1),
-- LIMIT filling the remaining slots. One query, so the top-up
-- excludes exactly the rows the similar branch returned — no
-- row-count bookkeeping, no duplicated similarity expression.
create or replace function public.search_suggestions(
  p_query text,
  p_limit integer default 5
)
returns table (
  id uuid,
  slug text,
  title_en text,
  title_ta text,
  artist text,
  album text,
  composer text,
  genre text,
  language text,
  duration_sec integer,
  audio_128_url text,
  audio_320_url text,
  cover_url text,
  status text,
  plays bigint,
  release_date date,
  rank numeric,
  similarity real
)
language sql
stable
set search_path = public
as $$
  with params as (
    select
      trim(coalesce(p_query, '')) as q,
      least(greatest(coalesce(p_limit, 5), 1), 10) as lim
  ),
  base as (
    select
      t.id as track_id,
      t.slug as track_slug,
      t.title_en as t_en,
      t.title_ta as t_ta,
      coalesce(a.name, '') as a_name,
      (coalesce(al.title_en, '') || ' ' || coalesce(al.title_ta, '')) as al_title,
      t.composer as t_composer,
      t.genre as t_genre,
      t.language as t_lang,
      t.duration_sec as t_dur,
      t.audio_128_url as t_a128,
      t.audio_320_url as t_a320,
      t.cover_url as t_cover,
      t.status as t_status,
      t.plays as t_plays,
      t.release_date as t_rel,
      greatest(
        similarity(
          coalesce(t.title_en, '') || ' ' || coalesce(t.title_ta, '') || ' ' ||
          coalesce(a.name, '') || ' ' || coalesce(t.composer, ''),
          (select q from params)
        ),
        word_similarity(
          coalesce(t.title_en, '') || ' ' || coalesce(t.title_ta, '') || ' ' ||
          coalesce(a.name, '') || ' ' || coalesce(t.composer, ''),
          (select q from params)
        )
      ) as sim
    from public.tracks t
    left join public.artists a on a.id = t.artist_id
    left join public.albums al on al.id = t.album_id
    where t.status = 'published'
      and (t.scheduled_at is null or t.scheduled_at <= now())
      and (t.release_date is null or t.release_date <= (now() at time zone 'Asia/Kolkata')::date)
      and (select q from params) <> ''
  ),
  similar_rows as (
    select b.*, 0 as ord from base b where b.sim > 0.15
  ),
  popular as (
    select b.*, 1 as ord from base b
    where b.track_id not in (select track_id from similar_rows)
  ),
  combined as (
    select * from similar_rows
    union all
    select * from popular
  )
  select
    c.track_id::uuid,
    c.track_slug::text,
    c.t_en::text,
    c.t_ta::text,
    c.a_name::text,
    c.al_title::text,
    c.t_composer::text,
    c.t_genre::text,
    c.t_lang::text,
    c.t_dur::integer,
    c.t_a128::text,
    c.t_a320::text,
    c.t_cover::text,
    c.t_status::text,
    c.t_plays::bigint,
    c.t_rel::date,
    0::numeric as rank,
    case when c.ord = 0 then c.sim::real else 0::real end as similarity
  from combined c
  -- Similar rows order by similarity; popular rows (ord 1) order
  -- by plays — their sim values are all <= 0.15 and meaningless.
  order by c.ord, (case when c.ord = 0 then c.sim end) desc nulls last, c.t_plays desc
  limit (select lim from params);
$$;

revoke all on function public.search_suggestions(text, integer) from public;
grant execute on function public.search_suggestions(text, integer) to anon, authenticated;


-- search_misses retention (90 days; Privacy page discloses this).
create or replace function public.cleanup_search_misses()
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare v_deleted integer;
begin
  delete from public.search_misses where created_at < now() - interval '90 days';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
revoke all on function public.cleanup_search_misses() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.cleanup_search_misses() to service_role';
  end if;
end $$;
delete from public.search_misses where created_at < now() - interval '90 days';
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('nandha-search-misses-cleanup', '17 3 * * *', 'select public.cleanup_search_misses()');
  end if;
exception when others then null;
end $$;

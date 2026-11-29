-- ============================================================================
-- Nandha Music — 014_search_fts.sql (item 18, 29 Nov 2026)
--
-- Server-side search: Postgres FTS (tsvector) + trigram fuzzy matching
-- over the catalog, a ranked search_tracks() RPC, a
-- search_suggestions() RPC for the empty state, and a
-- recent_searches table so signed-in users' recents sync across
-- devices (guests stay localStorage-only, as before).
--
-- WHY PLAIN FUNCTIONS, NOT SECURITY DEFINER (documented choice):
-- the existing codebase pattern (007/008) uses SECURITY DEFINER for
-- admin-only RPCs that must bypass RLS. Search is the opposite: it
-- is public, read-only, and must NEVER return a draft/scheduled
-- track to an anonymous caller. search_tracks() is therefore a plain
-- invoker-rights function — RLS applies inside it exactly as it
-- would to a direct SELECT, and the anon policy on tracks ("public
-- read published", 001) is the gatekeeper. A leaked grant cannot
-- escalate a reader, and a SECURITY DEFINER function that forgot the
-- status filter would. The status = 'published' filter is ALSO in
-- the query (belt and braces: defence in depth, and it keeps the
-- planner honest). Both functions set search_path = public.
--
-- TAMIL + TRANSLITERATION: Postgres has no Tamil stemmer, so the
-- tsvector uses the 'simple' configuration (no stemming — Tamil
-- tokens survive intact, English titles are short enough not to
-- need stemming). Postgres also has no Tamil transliterator, and
-- none is vendored here (no heavy dependency). Instead the client
-- sends TWO forms of the query (see src/lib/serverSearch.js,
-- buildSearchParams): p_query (raw — matches the Tamil columns)
-- and p_folded (the tested foldForSearch Latin form — matches the
-- Latin columns; every track carries a Latin title_en alongside
-- its Tamil title_ta). Transliterated matches rank BELOW exact
-- ones (rank band 80 vs 100). Fuzzy/typo matches come from pg_trgm
-- similarity on the concatenated text.
--
-- Rank bands (higher = better; ties break by plays desc, then
-- title): 100 exact substring on any field (raw query, Tamil or
-- Latin), 80 exact substring on a Latin field with the FOLDED
-- query (transliterated match), 40 + ts_rank*10 + similarity*20
-- for FTS/trigram matches (threshold similarity > 0.3 or an FTS
-- match). The client re-sorts defensively on the same keys.
--
-- NO SCHEMA CHANGE TO tracks: the indexes are expression indexes
-- (tsvector + trigram) over the existing columns, and the
-- artist/album names are joined at query time — no denormalised
-- column, no trigger, nothing for admin writes to keep in sync.
--
-- RECENT SEARCHES: new table public.recent_searches, same pattern
-- as followed_artists (003): owner-only RLS + admin read, grants to
-- authenticated only. Guests never touch it. The client treats the
-- table as best-effort: if this migration is NOT applied yet the
-- client sees PGRST205 and stays local-only (see
-- src/lib/serverSearch.js) — nothing breaks, nothing is faked.
--
-- Apply in the Supabase SQL Editor (morning dashboard step) BEFORE
-- relying on server search: until then the Search page falls back
-- to the client-side matcher over the loaded catalog and says so.
-- Idempotent — re-running is safe (if not exists / create or
-- replace / drop policy if exists).
--
-- NOT VERIFIED against a live database by the authoring agent (no
-- local Postgres in this environment): validate by running this
-- file in the SQL Editor and then, in the same session,
--   select slug, rank from public.search_tracks('மலையோரம்', 'malaiyoram', 5);
--   select slug, rank from public.search_tracks('vaazhvinil', 'valvinil', 5);
--   select slug from public.search_suggestions('vaazhvinl', 5);
-- The first must return the Malaiyoram track, the second the
-- Vaazhvinil track, the third a did-you-mean row for the typo.
-- ============================================================================

create extension if not exists pg_trgm;

-- ---------------------------------------------------------------------------
-- Expression indexes on tracks (no new columns).
-- ---------------------------------------------------------------------------

-- FTS: one tsvector over the searchable text of the row. 'simple'
-- keeps Tamil tokens intact (no stemmer for Tamil exists) and is
-- enough for short English titles.
create index if not exists idx_tracks_search_vector
  on public.tracks
  using gin (
    to_tsvector(
      'simple',
      coalesce(title_en, '') || ' ' ||
      coalesce(title_ta, '') || ' ' ||
      coalesce(composer, '') || ' ' ||
      coalesce(genre, '')
    )
  );

-- Fuzzy: trigram index on the same text, lowercased, for
-- similarity() / word_similarity() (typos, partial words, did-you-mean).
create index if not exists idx_tracks_search_trgm
  on public.tracks
  using gin (
    lower(
      coalesce(title_en, '') || ' ' ||
      coalesce(title_ta, '') || ' ' ||
      coalesce(composer, '') || ' ' ||
      coalesce(genre, '')
    ) gin_trgm_ops
  );

-- ---------------------------------------------------------------------------
-- search_tracks(p_query, p_folded, p_limit)
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- recent_searches — synced recents for signed-in users (003 pattern).
-- ---------------------------------------------------------------------------
create table if not exists public.recent_searches (
  user_id uuid not null references auth.users (id) on delete cascade,
  query text not null check (char_length(trim(query)) > 0 and char_length(query) <= 100),
  searched_at timestamptz not null default now(),
  primary key (user_id, query)
);

create index if not exists idx_recent_searches_user
  on public.recent_searches (user_id, searched_at desc);

alter table public.recent_searches enable row level security;

drop policy if exists "recent_searches: owner all" on public.recent_searches;
create policy "recent_searches: owner all"
  on public.recent_searches for all using (auth.uid() = user_id);

drop policy if exists "recent_searches: admin all" on public.recent_searches;
create policy "recent_searches: admin all"
  on public.recent_searches for all using (public.is_admin());

grant select, insert, update, delete
  on table public.recent_searches
  to authenticated;

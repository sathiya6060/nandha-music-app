// Catalog identity — uuid/slug helpers + slug -> DB uuid lookup.
// Split from supabaseCatalog.js (item #11, 29 Nov 2026):
// verbatim move, behaviour identical.

import { supabase } from '../supabase.js'


const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function isUuid(value) {
  return UUID_RE.test(String(value || ''))
}

/**
 * URL slug for a Latin name/title ("Nandha Music" -> "nandha-music").
 * Tamil-only strings collapse to '' — callers fall back to the id.
 */
export function slugify(value) {
  // S8786: no quantified negated class — single-char replacement plus
  // split/filter/join collapses runs and trims edges with the same
  // result as the old /[^a-z0-9]+/g + /^-+|-+$/g pair.
  return String(value || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '-')
    .split('-')
    .filter(Boolean)
    .join('-')
}

/**
 * Resolve a route id that may be a DB uuid, a slug, or a slugified
 * name/title (B1/H8): /album/annamalaiyar and /artist/nandha-music
 * are the slugs the app itself links to, while the DB rows carry
 * uuids. Matches id first, then the mapped `slug`, then a slugified
 * name/title, so both forms keep working.
 */
export function findByIdOrSlug(list, idOrSlug) {
  const key = String(idOrSlug || '')
  if (!key) return null
  return (
    (list || []).find((item) => {
      if (!item) return false
      if (String(item.id) === key) return true
      if (item.slug === key) return true
      const names = [item.name, item.nameEn, item.nameTa, item.titleEn, item.titleTa, item.title]
      return names.some((n) => n && slugify(n) === key)
    }) || null
  )
}

// slug -> DB uuid, populated by every successful fetch. Used by
// cache.js flushPlays (play_events.track_id is a uuid FK) and by
// supabaseAdmin.js (playlist membership, lyrics).
const slugToDbId = new Map()
export function registerTrackDbIds(list) {
  for (const tr of list || []) {
    if (tr?.slug && tr?.dbId) slugToDbId.set(tr.slug, tr.dbId)
    if (tr?.id && tr?.dbId) slugToDbId.set(tr.id, tr.dbId)
  }
}

/** Resolve UI track ids (slugs) to DB uuids. Unknown ids map to null.
 *  Review #11: when the REST lookup itself failed (offline / error),
 *  the returned Map carries `lookupFailed = true`, so callers can tell
 *  "no such track" from "could not ask" and retry instead of dropping. */
/** Max ids per `.in()` lookup (keeps the request URL well under limits). */
export const ID_LOOKUP_CHUNK = 100

export async function resolveTrackDbIds(ids) {
  const out = new Map()
  const needLookup = []
  for (const id of ids || []) {
    if (!id) continue
    if (isUuid(id)) {
      out.set(id, id)
      continue
    }
    if (slugToDbId.has(id)) out.set(id, slugToDbId.get(id))
    else needLookup.push(id)
  }
  if (needLookup.length > 0 && supabase) {
    // `.in()` goes into the request URL: a library of a few hundred
    // likes overflows the URL limit in one call and every id would come
    // back unresolved. Look up in chunks; one failed chunk only marks
    // the lookup retryable, it never discards the chunks that worked.
    for (let i = 0; i < needLookup.length; i += ID_LOOKUP_CHUNK) {
      try {
        const { data, error } = await supabase
          .from('tracks')
          .select('id, slug')
          .in('slug', needLookup.slice(i, i + ID_LOOKUP_CHUNK))
        if (!error && Array.isArray(data)) {
          for (const row of data) {
            slugToDbId.set(row.slug, row.id)
            out.set(row.slug, row.id)
          }
        } else {
          out.lookupFailed = true
        }
      } catch {
        /* offline — unresolved ids stay null (and the lookup is retryable) */
        out.lookupFailed = true
      }
    }
  }
  for (const id of ids || []) {
    if (!out.has(id)) out.set(id, null)
  }
  return out
}

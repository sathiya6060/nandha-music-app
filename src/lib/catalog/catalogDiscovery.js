// Catalog list helpers over an already-loaded track list.
// Split from supabaseCatalog.js (item #11, 29 Nov 2026):
// verbatim move, behaviour identical.

import { foldForSearch, trackMatchesQuery } from '../searchMatch.js'
import { getDaypart, REAL_TRACK_ID } from '../../data/catalog.js'
import { kolkataDateKey } from './catalogMappers.js'

// ---------------------------------------------------------------------------
// List helpers over an already-loaded track list (same rules as
// catalog.js, but parameterised so pages use Supabase data, not the
// static module list). Song of the Day honours the admin override
// (global since migration 034 — passed in by the caller; see
// getSongOfTheDayFrom), like catalog.js getSongOfTheDay.
// ---------------------------------------------------------------------------
export function searchTracksIn(list, query, { limit = 20 } = {}) {
  if (!foldForSearch(query)) return []
  const results = []
  for (const t of list || []) {
    if (t.status !== 'published') continue
    // Item 10: folded match — a Tamil query matches the Latin title
    // and a Latin query matches the Tamil title/album shown on cards.
    if (trackMatchesQuery(t, query)) {
      results.push(t)
      if (results.length >= limit) break
    }
  }
  return results
}

export function getDaypartTracksFrom(list, date = new Date()) {
  const part = getDaypart(date)
  return (list || [])
    .filter((t) => t.status === 'published' && part.genres.includes(t.genre))
    .slice(0, 20)
}

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function getDailyMixFrom(list, date = new Date(), limit = 20) {
  const published = (list || []).filter((t) => t.status === 'published')
  const dayOfYear = Math.floor((date - new Date(date.getFullYear(), 0, 0)) / 86400000)
  const rand = mulberry32(dayOfYear * 7919 + 13)
  const pool = [...published]
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  const mix = pool.slice(0, limit)
  const real = published.find((t) => t.id === REAL_TRACK_ID)
  if (real && !mix.some((t) => t.id === REAL_TRACK_ID)) mix[0] = real
  return mix
}

// `override` (migration 034): the GLOBAL admin override, as read by
// adminStore.js fetchSongOfDay — { date, trackId } or null (no
// override: automatic pick). Left undefined (old callers), the
// browser's cached copy in localStorage is read as before.
export function getSongOfTheDayFrom(list, date = new Date(), override) {
  try {
    const pick = override === undefined
      ? JSON.parse(localStorage.getItem('nandha-song-of-day') || 'null')
      : override
    if (pick && typeof pick === 'object' && (pick.date === kolkataDateKey(date) || pick.date === date.toDateString())) {
      const t = (list || []).find((tr) => tr.id === pick.trackId)
      if (t) return t
    }
  } catch { /* ignore */ }
  const devotionals = (list || []).filter((t) => t.status === 'published' && t.genre === 'Devotional')
  // IST day number: same pick for every listener, flips at IST midnight.
  const ist = new Date(date.getTime() + 330 * 60 * 1000)
  const dayOfYear = Math.floor((Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - Date.UTC(ist.getUTCFullYear(), 0, 0)) / 86400000)
  return devotionals[dayOfYear % devotionals.length]
    || (list || []).find((t) => t.id === REAL_TRACK_ID)
    || null
}

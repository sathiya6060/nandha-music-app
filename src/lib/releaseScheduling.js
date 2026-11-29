// Nandha Music — release scheduling, draft preview links, slug
// redirects, artist submissions (item 17, 29 Nov 2026).
//
// Pure helpers (no Supabase, no DOM) so they are unit-testable in
// Node. The server side of the same due-rule lives in the
// `publish-scheduled` Edge Function as SQL —
//   status = 'scheduled' AND (scheduled_at <= now() OR
//   (scheduled_at IS NULL AND release_date <= CURRENT_DATE))
// — and this module MUST mirror it: if the rule changes, change both
// and keep the mocked-time tests in
// src/lib/__tests__/releaseScheduling.test.js green.
//
// Scheduled tracks already exist in the schema (status 'scheduled' +
// scheduled_at since 002_gapfix_columns.sql + release_date since 001);
// nothing here invents a new status value.

export const PREVIEW_TOKEN_DAYS_DEFAULT = 7

function toDate(value) {
  if (value instanceof Date) return value
  if (typeof value === 'number') return new Date(value)
  if (typeof value !== 'string' || !value.trim()) return null
  const d = new Date(value.trim())
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * Is this track due to flip scheduled -> published at `now`?
 * Due when status is 'scheduled' and either scheduled_at has passed
 * (inclusive boundary) or, with no scheduled_at, the release_date is
 * today or earlier. Anything else — draft, published, unparseable
 * dates — is never due (fail closed, never throw).
 */
export function isDueForPublish(track, now = new Date()) {
  if (!track || track.status !== 'scheduled') return false
  const at = toDate(now)
  if (!at) return false
  const scheduledAt = toDate(track.scheduledAt)
  if (scheduledAt) return scheduledAt.getTime() <= at.getTime()
  // No scheduled_at: fall back to the release_date (a YYYY-MM-DD
  // date; parsed as UTC midnight, so a release dated today is due).
  const releaseDate = toDate(track.releaseDate)
  if (!releaseDate) return false
  return releaseDate.getTime() <= at.getTime()
}

/** The due subset of a track list, in input order. */
export function selectDueTracks(tracks, now = new Date()) {
  if (!Array.isArray(tracks)) return []
  return tracks.filter((t) => isDueForPublish(t, now))
}

/** Absolute draft-preview URL: /track/<slug>?preview=<token>. */
export function buildPreviewUrl(origin, slug, token) {
  // Strip trailing slashes without a quantifier-anchored regex (S8786:
  // /\/+$/ has super-linear backtracking on long slash runs).
  let base = String(origin || '')
  while (base.endsWith('/')) base = base.slice(0, -1)
  return `${base}/track/${slug}?preview=${token}`
}

/** True when a preview token's expiry has passed (or is missing/invalid). */
export function isPreviewExpired(expiresAt, now = new Date()) {
  const expiry = toDate(expiresAt)
  const at = toDate(now)
  if (!expiry || !at) return true
  return expiry.getTime() <= at.getTime()
}

/**
 * Resolve an old slug through the slug_redirects rows.
 * rows: [{ old_slug, track_id }] — returns the track uuid, or null
 * when the slug was never a track slug (a real 404).
 */
export function resolveOldSlug(redirectRows, slug) {
  if (!Array.isArray(redirectRows) || !slug) return null
  const wanted = String(slug)
  const row = redirectRows.find((r) => r && String(r.old_slug) === wanted)
  return row ? String(row.track_id) : null
}

const AUDIO_EXT_RE = /\.mp3$/i

/**
 * Validate an artist submission before any upload starts.
 * Returns an array of error keys (empty = valid): 'title' when
 * neither language has a title, 'artist' when no artist is picked,
 * 'audio' when the audio file is missing or not an mp3.
 */
export function validateSubmission({ titleEn, titleTa, artistId, audioFile } = {}) {
  const errors = []
  if (!String(titleEn || '').trim() && !String(titleTa || '').trim()) errors.push('title')
  if (!artistId) errors.push('artist')
  const file = audioFile
  const name = typeof file === 'string' ? file : file?.name || ''
  const type = typeof file === 'object' ? file?.type || '' : ''
  const looksAudio =
    AUDIO_EXT_RE.test(name) || (typeof type === 'string' && type.startsWith('audio/'))
  if (!file || !looksAudio) errors.push('audio')
  return errors
}

// Admin write primitives — timeouts, row-count guards, slug/status.
// Split from supabaseAdmin.js (item #11, 29 Nov 2026):
// verbatim move, behaviour identical.

export const UPLOAD_TIMEOUT_MS = 60 * 1000 // C6: storage uploads never hang silently
export const SAVE_TIMEOUT_MS = 180 * 1000 // C6: overall TrackEditor save timeout

/**
 * Race a promise against a timeout. storage-js v2.119.2 upload() has
 * NO AbortSignal parameter (verified against the installed package),
 * so the timeout cannot abort the underlying fetch — it only stops
 * the UI waiting forever. That is safe here: audio uploads are
 * upsert:true (a late finish just overwrites the same path) and cover
 * uploads use a unique Date.now() path (a late finish leaves one
 * orphaned object, never a wrong cover).
 */
export function withTimeout(promise, ms, label) {
  let timer = null
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label || 'Operation'} timed out after ${Math.round(ms / 1000)} seconds`)
      err.code = 'timeout'
      reject(err)
    }, ms)
  })
  return Promise.race([
    Promise.resolve(promise).finally(() => {
      if (timer !== null) clearTimeout(timer)
    }),
    timeout,
  ])
}

// ---------------------------------------------------------------------------
// Row-count checks (pasted-report C3): a Supabase update/delete that
// RLS silently blocks returns 0 rows with NO error. Every admin
// write below verifies rows were affected and throws the same
// message, so the UI can never report "Deleted/Saved" for a no-op.
// ---------------------------------------------------------------------------
export const NO_ROWS_ERROR = 'No rows affected — check admin role/RLS'

function noRowsError() {
  return new Error(NO_ROWS_ERROR)
}

/**
 * `.select().single()` turns "0 rows" into a PGRST116 error. Map that
 * (and only that) to the no-rows message; any other error re-throws
 * unchanged. Returns the row on success.
 */
export function singleRowOrThrow({ data, error }) {
  if (error) {
    if (error.code === 'PGRST116') throw noRowsError()
    throw error
  }
  if (!data) throw noRowsError()
  return data
}

/**
 * `.delete().select()` / `.update().select()` without .single():
 * the returned rows ARE the affected rows — 0 means RLS blocked it.
 * (One deliberate exception: the lyrics cleanup delete in
 * saveLyricsToSupabase — deleting lyrics that were never there is a
 * legitimate no-op, so it does not use this helper.)
 */
export function rowsOrThrow({ data, error }) {
  if (error) throw error
  if (!Array.isArray(data) || data.length === 0) throw noRowsError()
  return data
}

export function slugify(value) {
  let slug = String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
  // Trim leading/trailing '-' with a plain index scan — no regex.
  // S8786 flags /^-+|-+$/g AND the split /-+$/: a quantifier before
  // the end anchor can backtrack super-linearly. This scan is linear.
  let start = 0
  while (slug[start] === '-') start++
  let end = slug.length
  while (end > start && slug[end - 1] === '-') end--
  slug = slug.slice(start, end).slice(0, 80)
  return slug || `track-${Date.now().toString(36)}`
}

export function dbStatus(status) {
  const s = String(status || '').toLowerCase()
  return ['draft', 'scheduled', 'published'].includes(s) ? s : 'draft'
}

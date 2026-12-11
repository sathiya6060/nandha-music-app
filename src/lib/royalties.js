// Nandha Music — royalties / plays CSV export per artist (item 17).
//
// Pure helpers (no Supabase, no DOM) so they are unit-testable in
// Node. play_events rows are summed per track inside an inclusive
// date range; the CSV is RFC-4180 quoted so Tamil titles, commas and
// quotes in track/artist names survive a spreadsheet import.

function toDayKey(value) {
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return null
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function isInRange(dayKey, from, to) {
  if (!dayKey) return false
  if (from && dayKey < from) return false
  if (to && dayKey > to) return false
  return true
}

/**
 * Aggregate play_events into per-track rows for a date range.
 * playEvents: [{ track_id, count, played_at }]; tracksById: Map of
 * DB uuid -> { title, artist, slug }. Returns
 * [{ trackId, slug, title, artist, plays }] sorted by plays desc
 * (title asc on ties). Plays for unknown/deleted tracks, unparseable
 * dates and plays outside [from, to] are skipped, never counted;
 * a missing count counts as 1, a non-positive count is skipped.
 */
export function aggregateRoyalties(playEvents, tracksById, { from = null, to = null } = {}) {
  const totals = new Map()
  for (const event of Array.isArray(playEvents) ? playEvents : []) {
    if (!event || event.track_id == null) continue
    if (!(tracksById instanceof Map) || !tracksById.has(String(event.track_id))) continue
    if (!isInRange(toDayKey(event.played_at), from, to)) continue
    const id = String(event.track_id)
    const count = event.count == null ? 1 : Number(event.count) || 0
    if (count <= 0) continue
    totals.set(id, (totals.get(id) || 0) + count)
  }
  return [...totals.entries()]
    .map(([trackId, plays]) => {
      const track = tracksById.get(trackId) || {}
      return {
        trackId,
        slug: track.slug || '',
        title: track.title || '',
        artist: track.artist || '',
        plays,
      }
    })
    .sort((a, b) => b.plays - a.plays || String(a.title).localeCompare(String(b.title)))
}

/** RFC-4180 field escaping: quote when the value holds a comma, quote or newline. */
export function csvEscape(value) {
  let str = String(value ?? '')
  // SECURITY FIX: neutralise spreadsheet formulas (=,+,-,@,tab,CR).
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`
  if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`
  return str
}

const CSV_HEADER = 'track_id,slug,title,artist,plays,from,to'

/** Render aggregated rows as CSV (header + one row per track). */
export function toRoyaltiesCsv(rows, { from = '', to = '' } = {}) {
  const lines = [CSV_HEADER]
  for (const row of Array.isArray(rows) ? rows : []) {
    lines.push(
      [
        csvEscape(row.trackId),
        csvEscape(row.slug),
        csvEscape(row.title),
        csvEscape(row.artist),
        csvEscape(row.plays),
        csvEscape(from),
        csvEscape(to),
      ].join(','),
    )
  }
  return `${lines.join('\n')}\n`
}

/** Default export window: the last 30 days ending today (local dates). */
export function defaultRoyaltyRange(now = new Date()) {
  const to = toDayKey(now)
  const fromDate = new Date(now)
  fromDate.setDate(fromDate.getDate() - 29)
  return { from: toDayKey(fromDate), to }
}

/**
 * Review fix (10 Dec 2026, M6): query bounds for a local-date range.
 * aggregateRoyalties buckets plays by LOCAL day, so the fetch must
 * start at local midnight of `from` and end at local 23:59:59.999 of
 * `to` (the old UTC bounds missed 00:00–05:30 IST on the first day).
 */
export function royaltyQueryBounds({ from, to } = {}) {
  return {
    fromIso: new Date(`${from}T00:00:00`).toISOString(),
    toIso: new Date(`${to}T23:59:59.999`).toISOString(),
  }
}

export const PLAY_EVENTS_PAGE_SIZE = 1000
export const PLAY_EVENTS_MAX_ROWS = 100000 // PR #79 guard: 100k cap, never silent partial total

/**
 * Review fix (10 Dec 2026, M6): read every page of a PostgREST query.
 * PostgREST caps a response at max-rows (1000 by default) with NO
 * error, so one select silently undercounted. `fetchPage(from, to)`
 * must return the `{ data, error }` of `query.range(from, to)` on a
 * stably ordered query; paging stops at the first short page. An
 * error on any page returns `{ data: null, error }` (never a partial
 * total presented as complete).
 */
export async function fetchAllPages(fetchPage, pageSize = PLAY_EVENTS_PAGE_SIZE, maxRows = PLAY_EVENTS_MAX_ROWS) {
  const rows = []
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await fetchPage(start, start + pageSize - 1)
    if (error) return { data: null, error, truncated: false }
    const batch = Array.isArray(data) ? data : []
    rows.push(...batch)
    if (batch.length < pageSize) return { data: rows, error: null, truncated: false }
    if (rows.length >= maxRows) return { data: rows.slice(0, maxRows), error: null, truncated: true }
  }
}

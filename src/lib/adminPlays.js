// Admin reads of play_events. PostgREST returns at most `max-rows` rows
// per request (1000 on Supabase by default), so a single
// `.select()` silently TRUNCATES once a range holds more plays — which made
// the Royalties totals, the Analytics chart and the Dashboard sparkline
// under-count without any error. fetchPlayEvents() pages through the whole
// range (ordered by id so pages cannot overlap or skip) up to a hard cap and
// reports when the cap is hit instead of returning a wrong total quietly.

export const PLAY_PAGE_SIZE = 1000
export const PLAY_MAX_PAGES = 100 // 100k events per query; narrower ranges for more

/**
 * @param {object} supabase  supabase-js client
 * @param {{ from?: string, to?: string }} range  ISO timestamps (inclusive)
 * @returns {Promise<{ rows: Array, truncated: boolean, error: Error|null }>}
 */
export async function fetchPlayEvents(supabase, { from, to } = {}) {
  const rows = []
  for (let page = 0; page < PLAY_MAX_PAGES; page += 1) {
    let q = supabase.from('play_events').select('id, played_at, count, track_id')
    if (from) q = q.gte('played_at', from)
    if (to) q = q.lte('played_at', to)
    const start = page * PLAY_PAGE_SIZE
    const { data, error } = await q
      .order('id', { ascending: true })
      .range(start, start + PLAY_PAGE_SIZE - 1)
    if (error) return { rows: [], truncated: false, error }
    const batch = Array.isArray(data) ? data : []
    rows.push(...batch)
    if (batch.length < PLAY_PAGE_SIZE) return { rows, truncated: false, error: null }
  }
  return { rows, truncated: true, error: null }
}

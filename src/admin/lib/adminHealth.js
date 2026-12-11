// Admin redesign — shared components: health snapshot + storage probe.
//
// Pure helpers for the admin StatusStrip (src/admin/components/
// StatusStrip.jsx). No React, no Supabase calls inside
// getHealthSnapshot — it only folds already-known signals into one
// snapshot the strip can render. checkStorageHealth does the one
// live probe (a 1-object list from the public 'covers' bucket);
// checkDatabaseHealth probes the DB (a head-count on `tracks`) and
// checkEdgeFunctionHealth probes the get-audio-url Edge Function
// (a GET — not a mint — so any HTTP response proves reachability).
import { config, stripTrailingSlashes } from '../../lib/config.js'

export const HEALTH_PROBE_TIMEOUT_MS = 5000

/**
 * Fold the admin health signals into one snapshot.
 *
 * @param {object} input
 * @param {'supabase'|'error'|'unknown'|string} [input.catalogSource] — from
 *   getCatalogSource() in src/lib/supabaseCatalog.js. 'unknown' means no
 *   fetch has settled yet (the strip must show a neutral loading state,
 *   never the error label); anything unrecognised is treated the same.
 * @param {boolean} [input.roleWarning] — from getAdminRoleWarning()
 *   in src/lib/supabaseAdmin.js (true = the user_roles row is missing).
 * @param {'ok'|'fail'|'unknown'} [input.storage] — from
 *   checkStorageHealth() below.
 * @param {'ok'|'fail'|'unknown'} [input.database] — from
 *   checkDatabaseHealth() below (the /healthz-style DB probe).
 * @param {'ok'|'fail'|'unknown'} [input.edgeFunction] — from
 *   checkEdgeFunctionHealth() below (the get-audio-url probe).
 * @returns {{ dataSource: {status: 'live'|'error'|'loading', labelKey: string},
 *   role: {status: 'ok'|'missing'|'unknown'},
 *   storage: {status: 'ok'|'fail'|'unknown'},
 *   database: {status: 'ok'|'fail'|'unknown'},
 *   edgeFunction: {status: 'ok'|'fail'|'unknown'} }}
 */
export function getHealthSnapshot({ catalogSource, roleWarning, storage, database, edgeFunction } = {}) {
  const dataSource =
    catalogSource === 'supabase'
      ? { status: 'live', labelKey: 'admin.statusDataLive' }
      : catalogSource === 'error'
        ? { status: 'error', labelKey: 'admin.statusDataError' }
        : { status: 'loading', labelKey: 'admin.statusDataLoading' }
  const role =
    roleWarning === true
      ? { status: 'missing' }
      : roleWarning === false
        ? { status: 'ok' }
        : { status: 'unknown' }
  const storageStatus =
    storage === 'ok' || storage === 'fail' || storage === 'unknown' ? storage : 'unknown'
  const databaseStatus =
    database === 'ok' || database === 'fail' || database === 'unknown' ? database : 'unknown'
  const edgeFunctionStatus =
    edgeFunction === 'ok' || edgeFunction === 'fail' || edgeFunction === 'unknown'
      ? edgeFunction
      : 'unknown'
  return {
    dataSource,
    role,
    storage: { status: storageStatus },
    database: { status: databaseStatus },
    edgeFunction: { status: edgeFunctionStatus },
  }
}

export const STORAGE_PROBE_TIMEOUT_MS = 5000

/**
 * Probe database health: a head-count on `tracks` (no rows read —
 * the same `count: exact, head: true` shape the Dashboard already
 * uses for liked_tracks). Resolves 'ok' when PostgREST answers,
 * 'fail' when it answers with an error, and 'unknown' when there is
 * no client to probe or the probe does not answer within timeoutMs.
 * Never hangs: the timeout always wins the race.
 */
export async function checkDatabaseHealth(client, { timeoutMs = HEALTH_PROBE_TIMEOUT_MS } = {}) {
  if (!client || typeof client.from !== 'function') return 'unknown'
  const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : HEALTH_PROBE_TIMEOUT_MS
  let timer = null
  try {
    // 'id', not '*': since migration 029 authenticated has column-level
    // SELECT on tracks only, and '*' would be refused with 42501.
    const probe = client.from('tracks').select('id', { count: 'exact', head: true })
    const timedOut = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ __adminHealthTimeout: true }), timeout)
    })
    const result = await Promise.race([Promise.resolve(probe), timedOut])
    if (result && result.__adminHealthTimeout) return 'unknown'
    if (result && result.error) return 'fail'
    return 'ok'
  } catch {
    return 'fail'
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
}

/** URL of the get-audio-url Edge Function, or '' when unconfigured. */
export function getAudioEdgeFunctionUrl() {
  if (!config.supabaseUrl) return ''
  return `${stripTrailingSlashes(config.supabaseUrl)}/functions/v1/get-audio-url`
}

/**
 * Probe the get-audio-url Edge Function's reachability.
 *
 * An OPTIONS preflight is not a mint and answers 2xx (CORS), so
 * the probe never logs a console error (zero error/warning rule;
 * a GET probe 401'd in the console on every admin dashboard).
 * Only a network failure is 'fail', and a probe that does not
 * answer within timeoutMs is 'unknown' (same convention as the
 * storage probe). 'unknown' also when Supabase is unconfigured.
 * `url` is an override for tests; `fetchFn` defaults to global fetch.
 */
export async function checkEdgeFunctionHealth({
  fetchFn = fetch,
  timeoutMs = HEALTH_PROBE_TIMEOUT_MS,
  url = getAudioEdgeFunctionUrl(),
} = {}) {
  if (!url) return 'unknown'
  const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : HEALTH_PROBE_TIMEOUT_MS
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = setTimeout(() => controller?.abort(), timeout)
  try {
    await fetchFn(url, { method: 'OPTIONS', signal: controller?.signal })
    return 'ok'
  } catch (err) {
    return err?.name === 'AbortError' ? 'unknown' : 'fail'
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Probe Supabase Storage health: list 1 object from the public
 * 'covers' bucket. Resolves 'ok' when the list succeeds, 'fail'
 * when Storage answers with an error, and 'unknown' when there is
 * no client to probe or the probe does not answer within timeoutMs.
 * Never hangs: the timeout always wins the race.
 */
export async function checkStorageHealth(client, { timeoutMs = STORAGE_PROBE_TIMEOUT_MS } = {}) {
  if (!client || typeof client.storage?.from !== 'function') return 'unknown'
  const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : STORAGE_PROBE_TIMEOUT_MS
  let timer = null
  try {
    const probe = client.storage.from('covers').list('', { limit: 1 })
    const timedOut = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ __adminHealthTimeout: true }), timeout)
    })
    const result = await Promise.race([Promise.resolve(probe), timedOut])
    if (result && result.__adminHealthTimeout) return 'unknown'
    if (result && result.error) return 'fail'
    return 'ok'
  } catch {
    return 'fail'
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
}

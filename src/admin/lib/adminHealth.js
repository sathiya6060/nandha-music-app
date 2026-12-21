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
export function getHealthSnapshot({ catalogSource, roleWarning, storage, database, edgeFunction, redis, auth, sentry, posthog, lastCheckedAt, nowMs } = {}) {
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
  const norm = (v) => (v === 'ok' || v === 'fail' || v === 'unknown' || v === 'off' ? v : 'unknown')
  const checked = Number.isFinite(lastCheckedAt) ? lastCheckedAt : null
  const now = Number.isFinite(nowMs) ? nowMs : Date.now()
  return {
    dataSource,
    role,
    storage: { status: storageStatus },
    database: { status: databaseStatus },
    edgeFunction: { status: edgeFunctionStatus },
    redis: { status: norm(redis) },
    auth: { status: norm(auth) },
    sentry: { status: norm(sentry) },
    posthog: { status: norm(posthog) },
    lastCheckedAt: checked,
    stale: checked === null || now - checked > 120000,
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
    const res = await fetchFn(url, { method: 'OPTIONS', signal: controller?.signal })
    // Strict: any response is NOT ok (16 Dec audit). Only 2xx proves
    // the function is deployed and answering CORS correctly.
    return res && res.ok ? 'ok' : 'fail'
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

/** Redis heartbeat: PING with the bundled read-only token. 200 PONG
 *  only is 'ok'; 401/403/429/5xx is 'fail' (never silent fallback);
 *  unconfigured/timeout is 'unknown'. 1 command per probe; admin
 *  strip probes every 60s = ~43k/month worst case if admin tab is
 *  open 24x7, inside the 450K guard; normal use far less. */
export async function checkRedisHealth({ fetchFn = fetch, timeoutMs = HEALTH_PROBE_TIMEOUT_MS, url = config.upstashRedisUrl, token = config.upstashRedisToken } = {}) {
  if (!url || !token) return 'unknown'
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = setTimeout(() => controller?.abort(), timeoutMs)
  try {
    const res = await fetchFn(`${stripTrailingSlashes(url)}/ping`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller?.signal,
    })
    if (!res || !res.ok) return 'fail'
    const data = await res.json().catch(() => null)
    return data && data.result === 'PONG' ? 'ok' : 'fail'
  } catch (err) {
    return err?.name === 'AbortError' ? 'unknown' : 'fail'
  } finally { clearTimeout(timer) }
}

/** Auth heartbeat: signed-in session must resolve without error. */
export async function checkAuthHealth(client) {
  if (!client?.auth?.getSession) return 'unknown'
  try {
    const { data, error } = await client.auth.getSession()
    if (error) return 'fail'
    return data?.session ? 'ok' : 'unknown'
  } catch { return 'fail' }
}

/** 21 Dec 2026: probes timed out once and strip showed "unknown" for
 *  60s (flaky). Retry an 'unknown' once; ok/fail are final. */
export async function probeWithRetry(probeFn, { retries = 1 } = {}) {
  let status = await probeFn()
  for (let i = 0; i < retries && status === 'unknown'; i++) status = await probeFn()
  return status
}
/** Never downgrade a proven 'ok' to 'unknown' on a later timeout;
 *  a real 'fail' always overrides. */
export function mergeHealthStatus(prev, next) {
  if (next === 'unknown' && prev === 'ok') return 'ok'
  return next
}

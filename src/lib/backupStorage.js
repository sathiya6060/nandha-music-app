// Nandha Music — storage-backup helpers (item #7, 29 Nov 2026).
//
// Pure, side-effect-free helpers behind `scripts/backup-storage.mjs`.
// The script is READ-ONLY by construction: the only network request it
// can ever build is Supabase Storage's list endpoint
// (`POST /storage/v1/object/list/<bucket>` — a read, despite the POST;
// Supabase has no GET list API). `assertReadOnlyRequest` is the guard:
// every request passes through it before any fetch happens, and the
// vitest suite proves a write/delete request can never be built.
//
// Credentials come ONLY from the environment (never hardcoded, never
// logged, never placed in a URL):
//   SUPABASE_URL               e.g. https://<ref>.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY  service_role key — required because the
//                              `audio` bucket is private; the anon key
//                              cannot list it. Keep it out of the repo
//                              and out of the client bundle (.env only,
//                              local runs only).

// Buckets that hold user-visible content, in inventory order.
// `previews` exists live since 29 Nov 2026 (PR #20 dashboard step —
// migration 011 + public bucket + 4 clips); it is NOT in main yet, so
// on a fresh project the bucket is simply absent and the inventory
// records `missing: true` instead of failing.
export const BACKUP_BUCKETS = ['audio', 'covers', 'previews']

// Supabase Storage list page size. The CLI pages with offset until a
// short page comes back.
export const LIST_PAGE_SIZE = 1000

export const REQUIRED_BACKUP_ENV = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
]

/**
 * Validate the environment for a backup run. Returns
 * `{ ok: true }`, or `{ ok: false, missing: [...] }` naming the absent
 * variables (names only — values are never echoed back).
 * No network, no I/O: safe to call from tests and from `--dry-run`.
 */
export function validateBackupEnv(env = {}) {
  const missing = REQUIRED_BACKUP_ENV.filter(
    (name) => typeof env[name] !== 'string' || env[name].trim() === '',
  )
  return missing.length === 0 ? { ok: true } : { ok: false, missing }
}

/**
 * Build the single read-only request that lists one page of one bucket.
 * The service_role key is deliberately NOT part of the returned object:
 * the CLI attaches it as an Authorization header at send time, so a
 * logged or printed request can never leak it, and it never appears
 * in the URL.
 */
export function buildListRequest({ supabaseUrl, bucket, limit = LIST_PAGE_SIZE, offset = 0 }) {
  if (typeof supabaseUrl !== 'string' || !/^https:\/\//.test(supabaseUrl)) {
    throw new Error('backup: SUPABASE_URL must be an https URL')
  }
  if (typeof bucket !== 'string' || bucket.trim() === '' || /[/\s]/.test(bucket)) {
    throw new Error('backup: bucket name must be a single non-empty segment')
  }
  const pageLimit = Number(limit)
  const pageOffset = Number(offset)
  if (!Number.isInteger(pageLimit) || pageLimit < 1 || pageLimit > 1000) {
    throw new Error('backup: limit must be an integer between 1 and 1000')
  }
  if (!Number.isInteger(pageOffset) || pageOffset < 0) {
    throw new Error('backup: offset must be a non-negative integer')
  }
  return {
    method: 'POST',
    url: `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/list/${bucket}`,
    headers: { 'Content-Type': 'application/json' },
    body: { limit: pageLimit, offset: pageOffset, sortBy: { column: 'name', order: 'asc' } },
  }
}

/**
 * The read-only guard. Throws unless the request is exactly a Storage
 * list call for one of the known buckets. Anything else — DELETE, PUT,
 * PATCH, a POST to any other path, a GET with a destructive path — is
 * rejected before it can be sent. The CLI calls this on every request.
 */
export function assertReadOnlyRequest(request, supabaseUrl) {
  if (!request || typeof request !== 'object') {
    throw new Error('backup: refusing non-object request')
  }
  if (request.method !== 'POST') {
    throw new Error(`backup: refusing non-POST request (got ${request.method}) — backup is read-only`)
  }
  const base = String(supabaseUrl || '').replace(/\/$/, '')
  const prefix = `${base}/storage/v1/object/list/`
  if (typeof request.url !== 'string' || !request.url.startsWith(prefix)) {
    throw new Error('backup: refusing request outside the Storage list endpoint — backup is read-only')
  }
  const bucket = request.url.slice(prefix.length)
  if (!BACKUP_BUCKETS.includes(bucket)) {
    throw new Error(`backup: refusing list request for unknown bucket "${bucket}"`)
  }
  return true
}

/**
 * Dry-run plan: the exact requests a live run WOULD make (one first
 * page per bucket), without touching the network. This is what
 * `--dry-run` prints. No credentials are needed to build the plan.
 */
export function inventoryPlan({ supabaseUrl, buckets = BACKUP_BUCKETS }) {
  const unknown = buckets.filter((b) => !BACKUP_BUCKETS.includes(b))
  if (unknown.length > 0) {
    throw new Error(`backup: unknown bucket(s): ${unknown.join(', ')}`)
  }
  return buckets.map((bucket) => buildListRequest({ supabaseUrl, bucket }))
}

/** Summarise raw list-page rows into per-bucket counts. Pure. */
export function summariseInventory(pagesByBucket) {
  const buckets = {}
  let totalObjects = 0
  let totalBytes = 0
  for (const [bucket, rows] of Object.entries(pagesByBucket)) {
    const objects = (rows || []).filter((r) => r && typeof r.name === 'string')
    const bytes = objects.reduce(
      (sum, r) => sum + (Number.isFinite(r?.metadata?.size) ? r.metadata.size : 0),
      0,
    )
    buckets[bucket] = { objects: objects.length, bytes }
    totalObjects += objects.length
    totalBytes += bytes
  }
  return { buckets, totalObjects, totalBytes }
}

/**
 * Run a storage inventory. `mode` is `'dry-run'` (default) or `'live'`.
 * In dry-run mode `fetchImpl` is NEVER called — the vitest suite proves
 * this with a throwing mock — and the result is just the plan.
 * In live mode every request passes `assertReadOnlyRequest` first, and
 * pagination continues until a short page (fewer rows than requested).
 * `env` must already be validated with `validateBackupEnv`.
 * Returns `{ mode, requestsMade, inventory, summary }`.
 */
export async function runBackupInventory({
  env,
  mode = 'dry-run',
  buckets = BACKUP_BUCKETS,
  fetchImpl = globalThis.fetch,
  now = new Date(),
} = {}) {
  const check = validateBackupEnv(env || {})
  if (!check.ok) {
    throw new Error(
      `backup: refusing to run — missing env: ${check.missing.join(', ')}. ` +
        'Set them in the environment (see docs/backups.md); never hardcode keys.',
    )
  }
  if (mode !== 'dry-run' && mode !== 'live') {
    throw new Error(`backup: unknown mode "${mode}" (expected "dry-run" or "live")`)
  }
  const supabaseUrl = env.SUPABASE_URL.trim()
  const plan = inventoryPlan({ supabaseUrl, buckets })

  if (mode === 'dry-run') {
    return {
      mode,
      requestsMade: 0,
      generatedAt: now.toISOString(),
      plan: plan.map((r) => ({ method: r.method, url: r.url, body: r.body })),
      inventory: null,
      summary: null,
    }
  }

  const inventory = {}
  let requestsMade = 0
  for (const bucket of buckets) {
    const rows = []
    let offset = 0
    for (;;) {
      const request = buildListRequest({ supabaseUrl, bucket, offset })
      assertReadOnlyRequest(request, supabaseUrl)
      const res = await fetchImpl(request.url, {
        method: request.method,
        headers: {
          ...request.headers,
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        },
        body: JSON.stringify(request.body),
      })
      requestsMade += 1
      if (!res.ok) {
        // 404 here means "bucket does not exist" (e.g. `previews` on a
        // fresh project) — record it and move on, don't fail the run.
        if (res.status === 404) {
          inventory[bucket] = { missing: true, rows: [] }
          break
        }
        throw new Error(`backup: list ${bucket} failed with HTTP ${res.status}`)
      }
      const page = await res.json()
      if (!Array.isArray(page)) {
        throw new Error(`backup: list ${bucket} returned a non-array response`)
      }
      rows.push(...page)
      if (page.length < LIST_PAGE_SIZE) break
      offset += LIST_PAGE_SIZE
    }
    if (!inventory[bucket]) inventory[bucket] = { missing: false, rows }
  }
  const pagesByBucket = Object.fromEntries(
    Object.entries(inventory).map(([b, v]) => [b, v.rows]),
  )
  return {
    mode,
    requestsMade,
    generatedAt: now.toISOString(),
    plan: null,
    inventory,
    summary: summariseInventory(pagesByBucket),
  }
}

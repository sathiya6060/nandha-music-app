#!/usr/bin/env node
// Post-deploy / uptime smoke test for a deployed Nandha Music site.
//   node scripts/smoke-test.mjs <baseUrl> [expectedCommitSha]
// Checks (public GETs only — no sign-in, no writes):
//   / serves the app shell; /version.json is valid, not dirty and (when a
//   commit is given) matches it; /sw.js is JavaScript; the first built JS
//   asset loads; security headers are present on the shell.
// Retries each check with backoff (a fresh deploy takes a moment to
// propagate). Shell/version/asset checks get a ~3.5 min propagation
// window: 17 Dec 2026 v1.2.39 smoke failed on
// /assets/index-BYLRPCr7.css 404 and rolled back a good deploy — the
// asset existed in dist/ (shell-asset gate) and served 200 minutes
// later; Pages propagation outlasted the old 6x10 s window, and the
// shell captured once could name assets from a mixed deployment.
// Exit 0 = healthy, 1 = failed (message on stderr).
const [base, expected] = process.argv.slice(2)
if (!base) { console.error('usage: smoke-test.mjs <baseUrl> [expectedCommitSha]'); process.exit(2) }
function stripTrailingSlashes(value) {
  let end = value.length
  while (end > 0 && value[end - 1] === '/') end -= 1
  return value.slice(0, end)
}

// Remote response fields are untrusted log input: keep only printable,
// single-line characters before anything reaches stdout/stderr.
function safeLogValue(value) {
  return [...String(value ?? '')]
    .map((char) => {
      const code = char.codePointAt(0)
      return code < 32 || code === 127 ? '?' : char
    })
    .join('')
}

function isVersion(value) {
  if (typeof value !== 'string') return false
  const parts = value.split('.')
  return (
    parts.length === 3 &&
    parts.every(
      (part) =>
        part.length > 0 &&
        part.split('').every((char) => char >= '0' && char <= '9'),
    )
  )
}

const root = stripTrailingSlashes(base)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Hashed build assets are immutable: fetch the exact URL the shell
// names, no cache-bust query (a query can miss the propagated object
// and 404 while the real asset URL serves 200).
const HASHED_ASSET = /^\/assets\/.+-[A-Za-z0-9_-]{6,}\.(?:js|css)$/
async function get(path, attempt = 0) {
  const bust = HASHED_ASSET.test(path) ? '' : `${path.includes('?') ? '&' : '?'}smoke=${Date.now()}`
  const url = `${root}${path}${bust}`
  try {
    const res = await fetch(url, { headers: { 'cache-control': 'no-cache' }, redirect: 'follow' })
    return res
  } catch (err) {
    if (attempt < 5) { await sleep(3000); return get(path, attempt + 1) }
    throw err
  }
}

const failures = []
// Propagation window for deploy-facing checks: 12 attempts, backoff
// 5s -> 10s -> 20s capped (~3.5 min). A truly missing asset still
// fails (dist existence is gated pre-deploy by check-built-css-sw).
const PROPAGATION = { attempts: 12, baseDelayMs: 5000 }
const check = async (name, fn, { attempts = 6, baseDelayMs = 10000 } = {}) => {
  for (let i = 0; i < attempts; i += 1) {
    try { await fn(); console.log(`ok   ${name}`); return } catch (err) {
      if (i === attempts - 1) { const message = safeLogValue(err.message); failures.push(`${name}: ${message}`); console.error(`FAIL ${name}: ${message}`); return }
      const override = Number(process.env.SMOKE_RETRY_DELAY_MS)
      const delay = Number.isFinite(override) && override >= 0 && process.env.SMOKE_RETRY_DELAY_MS !== undefined
        ? override
        : Math.min(baseDelayMs * 2 ** Math.min(i, 2), 20000)
      console.log(`     retry ${name} attempt ${i + 2}/${attempts} in ${delay}ms: ${safeLogValue(err.message)}`)
      await sleep(delay)
    }
  }
}
const need = (cond, msg) => { if (!cond) throw new Error(msg) }

let shell = ''
let shellHeaders = new Headers()
// Re-fetch the shell on every asset attempt: during propagation the
// first shell can come from a mixed/old deployment naming assets
// that are not live yet; a stale capture must not fail the deploy.
const refreshShell = async () => {
  const res = await get('/')
  need(res.status === 200, `shell status ${res.status}`)
  shell = await res.text()
  shellHeaders = res.headers
  need(/id="root"/.test(shell), 'no #root in HTML')
}
await check('shell /', refreshShell, PROPAGATION)
await check('version.json', async () => {
  const res = await get('/version.json')
  need(res.status === 200, `status ${res.status}`)
  const v = await res.json()
  need(isVersion(v.version), `bad version ${safeLogValue(v.version)}`)
  // FIX (review): CI builds record dirty: null (commit from env/GitHub);
  // requiring false made every production deploy roll itself back.
  need(v.dirty !== true, 'build was made from a dirty tree')
  if (expected) need(v.commitSha === expected, `commit ${safeLogValue(v.commitSha)} != expected ${safeLogValue(expected)}`)
  console.log(`     version ${safeLogValue(v.version)} build ${safeLogValue(v.buildId)} commit ${safeLogValue(String(v.commitSha).slice(0, 7))}`)
}, PROPAGATION)
await check('service worker', async () => {
  const res = await get('/sw.js')
  need(res.status === 200, `status ${res.status}`)
  need(/javascript/.test(res.headers.get('content-type') || ''), `content-type ${safeLogValue(res.headers.get('content-type'))}`)
})
await check('main script asset', async () => {
  await refreshShell()
  const m = shell.match(/src="(\/assets\/[^"]+\.js)"/)
  need(m, 'no /assets/*.js in HTML')
  const res = await get(m[1])
  need(res.status === 200 && /javascript/.test(res.headers.get('content-type') || ''), `asset status ${res.status}`)
}, PROPAGATION)
await check('shell assets (fonts/boot-guard/icons/manifest)', async () => {
  // 16 Dec 2026: fonts.css + boot-guard.css 404ed in the console
  // while smoke stayed green — it never fetched shell assets.
  await refreshShell()
  const assets = [...new Set([...shell.matchAll(/(?:href|src)="(\/[^"#?]+)"/g)].map((x) => x[1]))]
    .filter((u) => !u.endsWith('.html') && !u.endsWith('.js'))
  need(assets.length > 0, 'no shell assets found')
  for (const asset of assets) {
    const res = await get(asset)
    need(res.status === 200, `${asset} status ${res.status}`)
  }
  console.log(`     shell assets ok: ${assets.join(', ')}`)
}, PROPAGATION)
await check('redis heartbeat (bundle token PING + home GET)', async () => {
  const m = shell.match(/src="(\/assets\/[^"]+\.js)"/)
  need(m, 'no asset for redis check')
  const js = await (await get(m[1])).text()
  const urlM = js.match(/https:\/\/[a-z0-9-]+\.upstash\.io/)
  if (!urlM) { console.log('     redis unconfigured in bundle — skipped'); return }
  const seg = js.slice(Math.max(0, urlM.index - 500), urlM.index + 800)
  const toks = [...seg.matchAll(/["'`]([A-Za-z0-9_-]{40,})["'`]/g)].map((x) => x[1])
  need(toks.length > 0, 'redis url in bundle but no token candidate')
  let lastStatus = 0
  for (const tok of toks) {
    const ping = await fetch(`${urlM[0]}/ping`, { headers: { Authorization: `Bearer ${tok}` } })
    lastStatus = ping.status
    if (!ping.ok) continue
    const home = await fetch(`${urlM[0]}/get/${encodeURIComponent('nandha:nandha-cache-v1:home')}`, { headers: { Authorization: `Bearer ${tok}` } })
    need(home.ok, `redis home GET status ${home.status}`)
    const data = await home.json().catch(() => ({}))
    console.log(`     redis PING ok, home ${typeof data.result === 'string' ? 'HIT' : 'MISS (auth ok)'}`)
    return
  }
  throw new Error(`redis PING failed status ${lastStatus} (silent fallback is FAIL)`)
})
await check('security headers', async () => {
  need(shellHeaders.get('content-security-policy'), 'CSP header missing')
  need(shellHeaders.get('strict-transport-security'), 'HSTS header missing')
})

if (failures.length) { console.error(`\nSMOKE FAILED (${failures.length}):\n- ${failures.join('\n- ')}`); process.exit(1) }
console.log('\nsmoke test: OK')

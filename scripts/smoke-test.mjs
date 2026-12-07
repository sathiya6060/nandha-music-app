#!/usr/bin/env node
// Post-deploy / uptime smoke test for a deployed Nandha Music site.
//   node scripts/smoke-test.mjs <baseUrl> [expectedCommitSha]
// Checks (public GETs only — no sign-in, no writes):
//   / serves the app shell; /version.json is valid, not dirty and (when a
//   commit is given) matches it; /sw.js is JavaScript; the first built JS
//   asset loads; security headers are present on the shell.
// Retries each check for up to ~60 s (a fresh deploy takes a moment to
// propagate). Exit 0 = healthy, 1 = failed (message on stderr).
const [base, expected] = process.argv.slice(2)
if (!base) { console.error('usage: smoke-test.mjs <baseUrl> [expectedCommitSha]'); process.exit(2) }
const root = base.replace(/\/+$/, '')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function get(path, attempt = 0) {
  const url = `${root}${path}${path.includes('?') ? '&' : '?'}smoke=${Date.now()}`
  try {
    const res = await fetch(url, { headers: { 'cache-control': 'no-cache' }, redirect: 'follow' })
    return res
  } catch (err) {
    if (attempt < 5) { await sleep(3000); return get(path, attempt + 1) }
    throw err
  }
}

const failures = []
const check = async (name, fn) => {
  for (let i = 0; i < 6; i += 1) {
    try { await fn(); console.log(`ok   ${name}`); return } catch (err) {
      if (i === 5) { failures.push(`${name}: ${err.message}`); console.error(`FAIL ${name}: ${err.message}`); return }
      await sleep(Number(process.env.SMOKE_RETRY_DELAY_MS ?? 10000))
    }
  }
}
const need = (cond, msg) => { if (!cond) throw new Error(msg) }

let shell = ''
let shellHeaders = new Headers()
await check('shell /', async () => {
  const res = await get('/')
  need(res.status === 200, `status ${res.status}`)
  shell = await res.text()
  shellHeaders = res.headers
  need(/id="root"/.test(shell), 'no #root in HTML')
})
await check('version.json', async () => {
  const res = await get('/version.json')
  need(res.status === 200, `status ${res.status}`)
  const v = await res.json()
  need(/^\d+\.\d+\.\d+$/.test(v.version), `bad version ${v.version}`)
  need(v.dirty === false, 'build was made from a dirty tree')
  if (expected) need(v.commitSha === expected, `commit ${v.commitSha} != expected ${expected}`)
  console.log(`     version ${v.version} build ${v.buildId} commit ${String(v.commitSha).slice(0, 7)}`)
})
await check('service worker', async () => {
  const res = await get('/sw.js')
  need(res.status === 200, `status ${res.status}`)
  need(/javascript/.test(res.headers.get('content-type') || ''), `content-type ${res.headers.get('content-type')}`)
})
await check('main script asset', async () => {
  const m = shell.match(/src="(\/assets\/[^"]+\.js)"/)
  need(m, 'no /assets/*.js in HTML')
  const res = await get(m[1])
  need(res.status === 200 && /javascript/.test(res.headers.get('content-type') || ''), `asset status ${res.status}`)
})
await check('security headers', async () => {
  need(shellHeaders.get('content-security-policy'), 'CSP header missing')
  need(shellHeaders.get('strict-transport-security'), 'HSTS header missing')
})

if (failures.length) { console.error(`\nSMOKE FAILED (${failures.length}):\n- ${failures.join('\n- ')}`); process.exit(1) }
console.log('\nsmoke test: OK')

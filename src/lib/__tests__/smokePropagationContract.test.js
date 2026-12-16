// Smoke propagation gate (17 Dec 2026): v1.2.39 deploy smoke failed
// on /assets/index-BYLRPCr7.css 404 and rolled back a good deploy.
// The asset existed in dist/ (shell-asset gate) and served 200
// minutes later — Pages propagation outlasted the old 6x10 s retry
// window, the shell was captured once (mixed deployment), and hashed
// assets got a cache-bust query. These contracts keep the fix:
// propagation window with backoff, fresh shell per asset attempt,
// exact hashed-asset URL. A truly missing asset still fails smoke
// after the window (fallback/missing = FAIL, never skip).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const smoke = readFileSync(path.join(root, 'scripts/smoke-test.mjs'), 'utf8')

describe('smoke propagation contract', () => {
  it('deploy-facing checks get a 12-attempt backoff propagation window', () => {
    expect(smoke).toContain('const PROPAGATION = { attempts: 12, baseDelayMs: 5000 }')
    expect(smoke).toContain('Math.min(baseDelayMs * 2 ** Math.min(i, 2), 20000)')
    // shell, version, main script, shell assets all use the window
    expect(smoke.match(/PROPAGATION\)/g)?.length).toBeGreaterThanOrEqual(4)
  })

  it('asset checks re-fetch the shell on every attempt (no stale capture)', () => {
    expect(smoke).toContain('const refreshShell = async () => {')
    expect(smoke.match(/await refreshShell\(\)/g)?.length).toBeGreaterThanOrEqual(2)
  })

  it('hashed assets are fetched at their exact URL, no cache-bust query', () => {
    expect(smoke).toContain('const HASHED_ASSET =')
    expect(smoke).toContain("HASHED_ASSET.test(path) ? ''")
  })

  it('retry attempts are logged and failure still fails (no skip)', () => {
    expect(smoke).toContain('retry ${name} attempt')
    expect(smoke).toContain('SMOKE FAILED')
    expect(smoke).toContain('process.exit(1)')
  })
})

// The live signed-in synthetic failed every run (3+ scheduled runs, 22 Dec
// 2026) with "VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are required":
// the workflow never passed them to Playwright, so signed-in playback on the
// live site was never checked. This contract keeps the env wired.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const wf = readFileSync('.github/workflows/synthetic.yml', 'utf8')
const spec = readFileSync('e2e/redis-cache-auth.spec.js', 'utf8')

describe('synthetic workflow env', () => {
  it('passes every variable the spec requires', () => {
    for (const name of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'E2E_LISTENER_EMAIL', 'E2E_LISTENER_PASSWORD']) {
      if (spec.includes(name)) expect(wf, `${name} is required by the spec but not passed`).toContain(`${name}: \${{ secrets.${name} }}`)
    }
  })
  it('the spec still requires the Supabase pair (so this test is not vacuous)', () => {
    expect(spec).toContain('VITE_SUPABASE_URL')
  })
})

describe('post-deploy + alerting (enterprise upgrade, 22 Dec 2026)', () => {
  const deploy = readFileSync('.github/workflows/deploy.yml', 'utf8')
  it('deploy runs the signed-in synthetic on the live site and rolls back on failure', () => {
    expect(deploy).toContain('id: synthetic_live')
    expect(deploy).toContain('playwright.synthetic.config.js')
    expect(deploy).toContain("steps.synthetic_live.outcome == 'failure'")
  })
  it('missing listener secrets are a visible UNVERIFIED warning, never a silent pass', () => {
    expect(deploy).toContain('::warning title=UNVERIFIED::')
    expect(deploy).toContain('GITHUB_STEP_SUMMARY')
  })
  it('synthetic runs every 30 minutes and opens a GitHub issue when it fails', () => {
    expect(wf).toContain('cron: "7,37 * * * *"')
    expect(wf).toContain('issues: write')
    expect(wf).toContain('gh issue create')
  })
})

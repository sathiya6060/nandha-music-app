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

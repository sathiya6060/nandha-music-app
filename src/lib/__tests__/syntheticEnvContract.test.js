import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// Permanent anti-loop contract (22 Dec 2026):
// Locks synthetic.yml secret env wiring, signed-playback assertions,
// and deploy.yml live-commit SHA smoke check so none can silently regress.
describe('synthetic & deploy-live anti-loop contracts', () => {
  it('synthetic.yml wires all 4 required secrets + EXPECTED_COMMIT_SHA', () => {
    const wf = readFileSync('.github/workflows/synthetic.yml', 'utf8')
    expect(wf).toContain('E2E_LISTENER_EMAIL: ${{ secrets.E2E_LISTENER_EMAIL }}')
    expect(wf).toContain('E2E_LISTENER_PASSWORD: ${{ secrets.E2E_LISTENER_PASSWORD }}')
    expect(wf).toContain('VITE_SUPABASE_URL: ${{ secrets.VITE_SUPABASE_URL }}')
    expect(wf).toContain('VITE_SUPABASE_ANON_KEY: ${{ secrets.VITE_SUPABASE_ANON_KEY }}')
    expect(wf).toContain('EXPECTED_COMMIT_SHA: ${{ inputs.expected_sha }}')
  })

  it('signed-playback.spec.js keeps full-song, non-preview, and post-gate assertions', () => {
    const spec = readFileSync('e2e/signed-playback.spec.js', 'utf8')
    expect(spec).toContain("expect(['signed', 'hls']).toContain(state.srcKind)")
    expect(spec).toContain('state.duration > 30')
    expect(spec).toContain('state.currentTime > 6.5')
    expect(spec).toContain('previewCount')
  })

  it('deploy.yml passes github.sha into smoke-test.mjs for live == main proof', () => {
    const dep = readFileSync('.github/workflows/deploy.yml', 'utf8')
    expect(dep).toContain('node scripts/smoke-test.mjs "$SITE_URL" "${{ github.sha }}"')
  })
})

// Regression (17 Dec 2026): the live synthetic workflow failed on every run
// because the specs it runs need VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY
// and the workflow never provided them. Every env var the live specs read
// must be wired in synthetic.yml.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const root = new URL('../../../', import.meta.url)
const read = (p) => readFileSync(new URL(p, root), 'utf8')
const wf = read('.github/workflows/synthetic.yml')

describe('synthetic.yml env wiring', () => {
  it.each(['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'E2E_LISTENER_EMAIL', 'E2E_LISTENER_PASSWORD'])(
    'passes %s from repo secrets',
    (name) => {
      expect(wf).toMatch(new RegExp(`${name}: \\$\\{\\{ secrets\\.${name} \\}\\}`))
    },
  )
  it('every envValue() the live specs read is wired', () => {
    const specs = ['e2e/delete-account.spec.js', 'e2e/redis-cache-auth.spec.js', 'e2e/signed-playback.spec.js']
    const needed = new Set()
    for (const s of specs) for (const m of read(s).matchAll(/envValue\('([A-Z0-9_]+)'\)/g)) needed.add(m[1])
    for (const name of needed) expect(wf, `${name} missing from synthetic.yml`).toContain(`${name}:`)
  })
})

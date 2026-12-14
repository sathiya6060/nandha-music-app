import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
describe('repo rules gate (owner 14 Dec 2026)', () => {
  it('AGENTS.md keeps E2E, fast-play, permanent-fix, zero-gap rules', () => {
    const s = readFileSync('AGENTS.md', 'utf8')
    for (const k of ['E2E cross-check ALL buttons', 'Fast play is a release blocker', 'Permanent fix only', 'Zero-gap target']) expect(s).toContain(k)
  })
})

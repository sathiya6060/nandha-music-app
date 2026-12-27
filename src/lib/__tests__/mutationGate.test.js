// Weekly Stryker mutation gate contract (22 Dec 2026).
// First scoped run: 52.57% — tests passed even when logic flipped.
// Boundary tests raised it to 82.80%; break floor is 80. This test
// fails in PR CI if the gate is weakened (floor lowered/removed,
// scope shrunk, weekly schedule dropped) without a deliberate edit
// here + docs/6docs/08-Gate-Rules.md.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('weekly mutation gate', () => {
  it('stryker config scopes the 10 critical modules with break floor 85', async () => {
    const config = (await import('../../../stryker.config.mjs')).default
    expect(config.mutate).toEqual([
      'src/lib/guestGate.js',
      'src/lib/adminGate.js',
      'src/lib/redisGuard.js',
      'src/lib/signedAudio.js',
      'src/lib/coverUrl.js',
      'src/player/queueUtils.js',
      'src/player/playerUtils.js',
      'src/player/playerHelpers.js',
      'src/lib/playlistOrder.js',
      'src/lib/userPlaylists.js',
    ])
    expect(config.thresholds.break).toBe(85)
    expect(config.testRunner).toBe('vitest')
  })

  it('workflow runs weekly + manual, never per-PR, with pinned actions', () => {
    const wf = read('.github/workflows/mutation.yml')
    expect(wf).toContain("cron: '30 4 * * 1'")
    expect(wf).toContain('workflow_dispatch')
    expect(wf).not.toContain('pull_request')
    expect(wf).toContain('npm run test:mutation')
    expect(wf).toContain('actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1')
    expect(wf).toContain('actions/setup-node@8fccf0ca330d3a1b8d209a36c68a3f9a8a28c9c0')
    expect(wf).toContain('contents: read')
  })

  it('package.json wires test:mutation + stryker devDependencies', () => {
    const pkg = JSON.parse(read('package.json'))
    expect(pkg.scripts['test:mutation']).toBe('stryker run')
    expect(pkg.devDependencies['@stryker-mutator/core']).toBeTruthy()
    expect(pkg.devDependencies['@stryker-mutator/vitest-runner']).toBeTruthy()
  })
})

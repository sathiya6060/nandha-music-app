import { describe, it, expect } from 'vitest'
import { evaluateRules } from '../../../scripts/check-pr-rules.mjs'
import { runLivePlaybackCheck } from '../../../scripts/live-playback-check.mjs'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))
const read = (p) => readFileSync(`${repoRoot}${p}`, 'utf8')

describe('PR rules gate', () => {
  it('fail PR without a test is rejected (R1)', () => {
    const p = evaluateRules({ title: 'fix(v1): x', files: ['docs/6docs/01-PRD.md', 'scripts/a.mjs'] })
    expect(p.join()).toMatch(/R1/)
  })
  it('fix wording anywhere in the title still needs a test (no title bypass)', () => {
    expect(evaluateRules({ title: 'chore(v1): fix redis', files: ['scripts/a.mjs'] }).join()).toMatch(/R1/)
    expect(evaluateRules({ title: 'v1.2.29 bug cleanup', files: ['scripts/a.mjs'] }).join()).toMatch(/R1/)
  })
  it('fix PR with a test and docs passes', () => {
    expect(evaluateRules({ title: 'fix: x', files: ['src/a.js', 'src/lib/__tests__/a.test.js', 'docs/6docs/03-App-Flow.md'] })).toEqual([])
  })
  it('runtime change without docs is rejected (R2)', () => {
    expect(evaluateRules({ title: 'feat: x', files: ['src/player/a.js'] }).join()).toMatch(/R2/)
    expect(evaluateRules({ title: 'feat: x', files: ['supabase/migrations/040_a.sql'] }).join()).toMatch(/R2/)
  })
  it('docs-only, test-only and dependency bumps are exempt', () => {
    expect(evaluateRules({ title: 'docs: x', files: ['docs/6docs/01-PRD.md'] })).toEqual([])
    expect(evaluateRules({ title: 'test: x', files: ['src/lib/__tests__/a.test.js'] })).toEqual([])
    expect(evaluateRules({ title: 'chore(deps): bump', files: ['package.json', 'src/x.js'] })).toEqual([])
  })
})

// 20 Dec 2026 (v1.2.52): deploy.yml's live-playback-check step was
// hardcoded `continue-on-error: false` in v1.2.46 (always enforced), but
// a stale comment above it and docs/6docs/00-RULES.md rule 11 still
// described an opt-in PLAYBACK_GATE_ENFORCE repo variable that is never
// read anywhere in the workflow -- the doc/comment drifted from the
// actual gate behaviour. These checks keep the two in sync.
describe('live-playback-check gate: workflow and docs agree (v1.2.52)', () => {
  const deployYml = read('.github/workflows/deploy.yml')
  const rulesDoc = read('docs/6docs/00-RULES.md')

  it('deploy.yml never references a PLAYBACK_GATE_ENFORCE variable', () => {
    // No such variable is read (vars./secrets.) anywhere in the workflow,
    // and no comment should claim one exists or gates behaviour.
    expect(deployYml).not.toMatch(/PLAYBACK_GATE_ENFORCE/)
  })

  it('the live playback check step is unconditionally enforced', () => {
    const stepMatch = deployYml.match(
      /- name: Live playback check\n\s*id: playback\n\s*continue-on-error: (\S+)/,
    )
    expect(stepMatch).not.toBeNull()
    expect(stepMatch[1]).toBe('false')
    // Its failure must be part of the rollback condition.
    expect(deployYml).toMatch(/steps\.playback\.outcome == 'failure'/)
  })

  it('00-RULES.md rule 11 does not describe a PLAYBACK_GATE_ENFORCE opt-in', () => {
    expect(rulesDoc).not.toMatch(/PLAYBACK_GATE_ENFORCE/)
    const rule11 = rulesDoc.split('\n').find((line) => line.startsWith('| 11 |'))
    expect(rule11).toBeTruthy()
    expect(rule11).toMatch(/enforced/i)
    expect(rule11).not.toMatch(/alert-only/i)
  })
})

function fakeFetch({ catalog = 200, mint = 200, audio = 206, size = 4096, delay = 0, catalogDelay = 0 } = {}) {
  let t = 0
  const now = () => t
  const f = async (url) => {
    if (String(url).includes('/rest/v1/tracks')) {
      t += catalogDelay
      return { ok: catalog === 200, status: catalog, json: async () => [{ audio_128_url: 'audio/song.mp3' }] }
    }
    if (String(url).includes('get-audio-url')) {
      t += delay
      return { ok: mint === 200, status: mint, json: async () => ({ url: 'https://nandha-music-audio.t3.tigrisfiles.io/p.mp3' }) }
    }
    return { ok: true, status: audio, arrayBuffer: async () => new ArrayBuffer(size) }
  }
  return { f, now }
}
const cfg = { supabaseUrl: 'https://x.supabase.co', anonKey: 'k' }

describe('live playback check', () => {
  it('passes when catalog, mint and audio bytes are fast', async () => {
    const { f, now } = fakeFetch()
    expect(await runLivePlaybackCheck(cfg, f, now)).toMatchObject({ ok: true })
  })
  it.each([
    [{ catalog: 500 }, 'catalog_500'],
    [{ mint: 403 }, 'mint_403'],
    [{ audio: 403 }, 'audio_403'],
    [{ size: 10 }, 'audio_too_small'],
    [{ delay: 2000 }, 'too_slow'],
  ])('fails loudly for %j', async (opts, reason) => {
    const { f, now } = fakeFetch(opts)
    expect(await runLivePlaybackCheck(cfg, f, now)).toMatchObject({ ok: false, reason })
  })
  it('catalog is setup, not click time (v1.2.34 measure fix)', async () => {
    // Home loads the catalog before any Play tap; timing it made CI
    // report 2522 ms too_slow while live play_timing was 806 ms.
    const { f, now } = fakeFetch({ catalogDelay: 2000 })
    const res = await runLivePlaybackCheck(cfg, f, now)
    expect(res).toMatchObject({ ok: true, catalogMs: 2000 })
    expect(res.attempts).toHaveLength(3)
  })
  it('median gate: one cold/spike attempt cannot fail a fast backend', async () => {
    // delay only via fake clock: first mint +3000, rest +100
    let t = 0
    const now2 = () => t
    let calls = 0
    const f2 = async (url) => {
      if (String(url).includes('/rest/v1/tracks')) return { ok: true, status: 200, json: async () => [{ audio_128_url: 'audio/song.mp3' }] }
      if (String(url).includes('get-audio-url')) { calls += 1; t += calls === 1 ? 3000 : 100; return { ok: true, status: 200, json: async () => ({ url: 'https://nandha-music-audio.t3.tigrisfiles.io/p.mp3' }) } }
      return { ok: true, status: 206, arrayBuffer: async () => new ArrayBuffer(4096) }
    }
    const res = await runLivePlaybackCheck(cfg, f2, now2)
    expect(res.ok).toBe(true)
    expect(res.ms).toBe(100)
    expect(res.attempts.map((a) => a.ms)).toEqual([3000, 100, 100])
  })
  it('median over budget still fails too_slow (genuinely slow backend)', async () => {
    const { f, now } = fakeFetch({ delay: 2000 })
    const res = await runLivePlaybackCheck(cfg, f, now)
    expect(res).toMatchObject({ ok: false, reason: 'too_slow', ms: 2000 })
  })
  it('refuses to fetch a minted URL on an unknown host (SSRF guard)', async () => {
    const f = async (url) => String(url).includes('/rest/v1/tracks')
      ? { ok: true, status: 200, json: async () => [{ audio_128_url: 'a.mp3' }] }
      : { ok: true, status: 200, json: async () => ({ url: 'https://evil.example/x.mp3' }) }
    expect(await runLivePlaybackCheck(cfg, f)).toMatchObject({ ok: false, reason: 'mint_host_not_allowed' })
  })
  it('missing config is a FAIL, never a silent pass', async () => {
    expect(await runLivePlaybackCheck({}, fetch)).toMatchObject({ ok: false, reason: 'config_missing' })
  })
})

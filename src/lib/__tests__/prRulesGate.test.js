import { describe, it, expect } from 'vitest'
import { evaluateRules, prBodyFromEvent, deletedCodeAlerts, parseDiffStats } from '../../../scripts/check-pr-rules.mjs'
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
  it('gate-code change without impact ack is rejected (R3 alert)', () => {
    const p = evaluateRules({ title: 'chore: tweak ci', files: ['.github/workflows/ci.yml'] })
    expect(p.join()).toMatch(/R3 GATE ALERT/)
    expect(evaluateRules({ title: 'chore: x', files: ['scripts/check-pr-rules.mjs'] }).join()).toMatch(/R3/)
    expect(evaluateRules({ title: 'chore: x', files: ['e2e/live-cover.spec.js'] }).join()).toMatch(/R3/)
    expect(evaluateRules({ title: 'chore: x', files: ['lighthouserc.pagespeed.cjs'] }).join()).toMatch(/R3/)
    expect(evaluateRules({ title: 'chore: x', files: ['.github/CODEOWNERS'] }).join()).toMatch(/R3/)
  })
  it('gate-code change with a real impact ack passes (R3)', () => {
    const body = '- [x] Gate impact reviewed: adds R3 alert, no existing gate weakened'
    expect(evaluateRules({ title: 'chore: x', body, files: ['.github/workflows/ci.yml', 'scripts/check-pr-rules.mjs'] })).toEqual([])
  })
  it('placeholder or unchecked gate ack still fails (R3, no rubber stamp)', () => {
    expect(evaluateRules({ title: 'chore: x', body: '- [x] Gate impact reviewed: ok', files: ['e2e/gate.js'] }).join()).toMatch(/R3/)
    expect(evaluateRules({ title: 'chore: x', body: '- [ ] Gate impact reviewed: real impact text here', files: ['e2e/gate.js'] }).join()).toMatch(/R3/)
  })
  it('dependency bump touching a workflow still alerts (R3, no bot bypass)', () => {
    expect(evaluateRules({ title: 'chore(deps): bump actions', files: ['.github/workflows/ci.yml'] }).join()).toMatch(/R3/)
  })
  it('non-gate change needs no gate ack (R3)', () => {
    expect(evaluateRules({ title: 'docs: x', files: ['docs/6docs/01-PRD.md', 'src/player/a.js', 'src/lib/__tests__/a.test.js'] })).toEqual([])
  })
  it('PR body is read from the Actions event payload (R3 without ci.yml edit)', () => {
    expect(prBodyFromEvent({ pull_request: { body: 'hello' } })).toBe('hello')
    expect(prBodyFromEvent({})).toBe('')
    expect(prBodyFromEvent(null)).toBe('')
  })
  it('deleting a whole code file without a deleted-code ack is rejected (R4 alert)', () => {
    const diffStats = [{ file: 'src/lib/redisGuard.js', added: 0, deleted: 120, status: 'D' }]
    const p = evaluateRules({ title: 'chore: cleanup', files: ['src/lib/redisGuard.js'], diffStats })
    expect(p.join()).toMatch(/R4 DELETED CODE ALERT/)
    expect(p.join()).toMatch(/redisGuard\.js/)
  })
  it('deleting a test/gate file alerts even when small (R4, gate removal)', () => {
    const diffStats = [{ file: 'src/lib/__tests__/artistPage.test.js', added: 0, deleted: 5, status: 'D' }]
    expect(evaluateRules({ title: 'chore: x', diffStats }).join()).toMatch(/R4/)
  })
  it('large net deletion from one code file alerts (R4)', () => {
    const diffStats = [{ file: 'src/pages/Artist.jsx', added: 2, deleted: 40, status: 'M' }]
    expect(evaluateRules({ title: 'chore: simplify', diffStats }).join()).toMatch(/R4 DELETED CODE ALERT.*Artist\.jsx \(-40\/\+2\)/)
  })
  it('many small net deletions totalling >=50 alert (R4, no slice-by-slice bypass)', () => {
    const diffStats = Array.from({ length: 6 }, (_, i) => ({ file: `src/lib/mod${i}.js`, added: 0, deleted: 10, status: 'M' }))
    expect(deletedCodeAlerts(diffStats)).toHaveLength(1)
    expect(evaluateRules({ title: 'chore: trim', diffStats }).join()).toMatch(/R4/)
  })
  it('deleted-code ack with a real reason passes; placeholder/unchecked fails (R4)', () => {
    const diffStats = [{ file: 'src/lib/old.js', added: 0, deleted: 80, status: 'D' }]
    const body = '- [x] Deleted code reviewed: old.js replaced by new.js, same exports, tests cover it'
    expect(evaluateRules({ title: 'chore: x', body, diffStats })).toEqual([])
    expect(evaluateRules({ title: 'chore: x', body: '- [x] Deleted code reviewed: ok', diffStats }).join()).toMatch(/R4/)
    expect(evaluateRules({ title: 'chore: x', body: '- [ ] Deleted code reviewed: real reason text here', diffStats }).join()).toMatch(/R4/)
  })
  it('small edits, line-for-line replacements, docs and lockfile churn do not alert (R4)', () => {
    const diffStats = [
      { file: 'src/lib/a.js', added: 30, deleted: 32, status: 'M' },
      { file: 'src/lib/b.js', added: 1, deleted: 5, status: 'M' },
      { file: 'docs/6docs/01-PRD.md', added: 0, deleted: 200, status: 'D' },
      { file: 'package-lock.json', added: 10, deleted: 900, status: 'M' },
    ]
    expect(deletedCodeAlerts(diffStats)).toEqual([])
    expect(evaluateRules({ title: 'chore: x', diffStats })).toEqual([])
  })
  it('parseDiffStats reads numstat + name-status incl. binary and deleted files (R4 input)', () => {
    const stats = parseDiffStats('3\t40\tsrc/a.js\n-\t-\tpublic/x.png\n0\t9\tsrc/gone.js\n', 'M\tsrc/a.js\nM\tpublic/x.png\nD\tsrc/gone.js\n')
    expect(stats).toEqual([
      { file: 'src/a.js', added: 3, deleted: 40, status: 'M' },
      { file: 'public/x.png', added: 0, deleted: 0, status: 'M' },
      { file: 'src/gone.js', added: 0, deleted: 9, status: 'D' },
    ])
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

import { describe, it, expect } from 'vitest'
import { evaluateRules } from '../../../scripts/check-pr-rules.mjs'
import { runLivePlaybackCheck } from '../../../scripts/live-playback-check.mjs'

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
  it('catalog time counts toward the 1.5 s budget', async () => {
    const { f, now } = fakeFetch({ catalogDelay: 2000 })
    expect(await runLivePlaybackCheck(cfg, f, now)).toMatchObject({ ok: false, reason: 'too_slow' })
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

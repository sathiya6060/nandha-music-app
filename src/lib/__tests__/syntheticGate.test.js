// Permanent gate for the synthetic runs that failed 2026-12-22
// (51115032289 / 51115562581): the delete-account + redis-cache-auth
// specs read VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY from the step
// env, but synthetic.yml never wired them, and signed-playback clicked
// the track title (a link to the track page, no autoplay) instead of
// the card play button, so audio srcKind stayed 'none'. These contract
// checks run in CI on every PR so neither regression can return.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('synthetic workflow gate', () => {
  it('wires the VITE Supabase env the synthetic specs read', () => {
    const workflow = read('.github/workflows/synthetic.yml')
    expect(workflow).toContain(
      'VITE_SUPABASE_URL: ${{ secrets.VITE_SUPABASE_URL }}',
    )
    expect(workflow).toContain(
      'VITE_SUPABASE_ANON_KEY: ${{ secrets.VITE_SUPABASE_ANON_KEY }}',
    )
  })

  it('signed-playback starts playback via the card play button', () => {
    const spec = read('e2e/signed-playback.spec.js')
    const config = read('playwright.synthetic.config.js')
    expect(spec).toContain('.track-card__play-btn')
    expect(spec).toContain("src.startsWith('blob:')")
    expect(spec).toContain('state.duration > 30')
    expect(spec).toContain('let retried = false')
    expect(spec).toContain('resumeBtn'); expect(spec).toContain('retryCount < 2'); expect(spec).toContain('[signed-playback] stall-retry'); expect(spec).toContain('[signed-playback] final-state'); expect(spec).not.toContain('state?.paused) {'); expect(read('src/player/useAudioEngine.js')).toContain('!audio.paused || audio.currentTime === 0')
    expect(config).toContain("channel: 'chrome'")
    expect(config).toContain('--autoplay-policy=no-user-gesture-required')
    expect(read('src/player/useAudioEngine.js')).toContain('canplay'); expect(read('src/player/useAudioEngine.js')).toContain('hlsRaceOpen = false; resolve(null) }, 12000)'); expect(read('src/player/useAudioEngine.js')).not.toContain('setTimeout(() => resolve(null), 800)')
    expect(spec).toContain('!Number.isFinite(state.duration)')
    expect(spec).not.toContain('getByText(TRACK_TA).first().click()')
  })

  it('redis guard never queries profiles for anonymous', () => {
    const guard = read('src/lib/redisGuard.js')
    expect(guard).toContain('if (!userId) return false')
  })

  it('tamil-christian-songs alias resolves', () => {
    expect(read('functions/_middleware.js')).toContain(
      "'/tamil-christian-songs': '/discover'",
    )
    expect(read('public/_routes.json')).toContain('/tamil-christian-songs')
  })
})

describe('synthetic never-repeat permanent regression gate', () => {
  it('locks delivery, codec/host, deploy proof and diagnostics', () => {
    const workflow = read('.github/workflows/synthetic.yml')
    const config = read('playwright.synthetic.config.js')
    const spec = read('e2e/signed-playback.spec.js')
    const engine = read('src/player/useAudioEngine.js')
    const gateDoc = read('docs/permanent-gate.md')
    expect(workflow).toContain('expected_sha:')
    expect(workflow).toContain('EXPECTED_COMMIT_SHA: ${{ inputs.expected_sha }}')
    expect(workflow).toContain('cron: "7,37 * * * *"')
    expect(config).toContain('retries: 0')
    expect(spec).toContain('[signed-playback] stall-retry')
    expect(spec).toContain('[signed-playback] final-state')
    expect(spec).toContain('readyState')
    expect(spec).toContain('networkState')
    expect(engine).toContain('hlsRaceOpen = false; resolve(null) }, 12000)')
    expect(engine).not.toContain('setTimeout(() => resolve(null), 800)')
    expect(gateDoc).toContain('Synthetic signed-playback never-repeat gate')
  })
})

describe('synthetic run 54 HLS duration gate', () => {
  it('polls 75s for stepwise HLS duration growth, assertions unchanged', () => {
    const spec = read('e2e/signed-playback.spec.js')
    const config = read('playwright.synthetic.config.js')
    expect(spec).toContain('Date.now() + 75000')
    expect(spec).toContain('state.duration > 30')
    expect(config).toContain('timeout: 150 * 1000')
    expect(config).toContain('retries: 0')
  })
})











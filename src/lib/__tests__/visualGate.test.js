import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8')

// Visual regression never-miss gate (visual-testing rule):
// baselines generated ONLY on CI Linux, dynamic content masked,
// frozen clock, animations disabled, baseline count never drops.
describe('visual regression gate', () => {
  it('generates baselines only on CI Linux via manual dispatch', () => {
    const wf = read('.github/workflows/update-visual-baselines.yml')
    expect(wf).toContain('workflow_dispatch:')
    expect(wf).toContain('runs-on: ubuntu-latest')
    expect(wf).toContain('playwright test e2e/visual.spec.js --update-snapshots')
    expect(wf).toContain('contents: read')
    expect(wf).not.toContain('pull_request:')
    expect(wf).not.toContain('windows-latest')
    expect(wf).not.toContain('macos-latest')
  })

  it('masks dynamic content and freezes time in visual spec', () => {
    const spec = read('e2e/visual.spec.js')
    expect(spec).toContain('song-of-the-day')
    expect(spec).toContain('daily-mix')
    expect(spec).toContain('daypart-section')
    expect(spec).toContain('mask:')
    expect(spec).toContain("animations: 'disabled'")
    expect(spec).toContain('maxDiffPixelRatio: 0.05')
    expect(spec).toContain('page.clock.setFixedTime(FROZEN_TIME)')
    expect(spec).not.toContain('test.skip')
    expect(spec).not.toContain('test.fixme')
  })

  it('keeps at least 19 committed baselines with base64 twins', () => {
    const files = readdirSync(resolve(process.cwd(), 'e2e/visual-baselines'))
    const twins = files.filter((f) => f.endsWith('.png.b64'))
    expect(twins.length).toBeGreaterThanOrEqual(19)
  })

  it('documents CI Linux rule and official free limits', () => {
    const docs = read('docs/visual-regression.md')
    expect(docs).toContain('CI Linux')
    expect(docs).toContain('free for public repositories')
  })
})

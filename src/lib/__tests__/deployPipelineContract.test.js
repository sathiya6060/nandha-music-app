// Deploy pipeline rollback-path contract (gate-rules PR, 2 Jan 2027).
// Static structural contract: no real production deploy is triggered.
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { parse } from 'yaml'

const WORKFLOW_PATH = '.github/workflows/deploy.yml'

function loadWorkflow() {
  if (!existsSync(WORKFLOW_PATH)) throw new Error(`missing ${WORKFLOW_PATH}`)
  return parse(readFileSync(WORKFLOW_PATH, 'utf8'))
}

describe('deploy.yml rollback path contract', () => {
  it('records the previously-live deployment id before deploying (rollback target)', () => {
    const wf = loadWorkflow()
    const steps = wf.jobs.deploy.steps
    const prevStep = steps.find((s) => s.id === 'prev')
    expect(prevStep).toBeTruthy()
    expect(prevStep.run).toMatch(/id=\$\(curl/)
    expect(prevStep.run).toMatch(/echo "id=\$id" >> "\$GITHUB_OUTPUT"/)
  })

  it('the rollback step only fires on failure of smoke/playback/cover_live/synthetic_live, and only when a previous id was captured', () => {
    const wf = loadWorkflow()
    const steps = wf.jobs.deploy.steps
    const rollback = steps.find((s) => String(s.name || '').toLowerCase().includes('roll back'))
    expect(rollback).toBeTruthy()
    const cond = String(rollback.if || '')
    expect(cond).toMatch(/failure\(\)/)
    for (const id of ['smoke', 'playback', 'cover_live', 'synthetic_live']) {
      expect(cond).toContain(`steps.${id}.outcome == 'failure'`)
    }
    expect(cond).toContain("steps.prev.outputs.id != ''")
  })

  it('the rollback curl uses --fail so a failed rollback cannot report success silently', () => {
    const wf = loadWorkflow()
    const steps = wf.jobs.deploy.steps
    const rollback = steps.find((s) => String(s.name || '').toLowerCase().includes('roll back'))
    expect(rollback.run).toMatch(/curl\s+--fail/)
  })

  it('the live playback check step is an unconditional gate (continue-on-error: false), not opt-in', () => {
    const wf = loadWorkflow()
    const steps = wf.jobs.deploy.steps
    const playback = steps.find((s) => s.id === 'playback')
    expect(playback).toBeTruthy()
    expect(playback['continue-on-error']).toBe(false)
  })

  it('every step whose outcome the rollback condition checks actually has a matching step id in the workflow', () => {
    const wf = loadWorkflow()
    const steps = wf.jobs.deploy.steps
    const ids = new Set(steps.map((s) => s.id).filter(Boolean))
    for (const id of ['smoke', 'playback', 'cover_live', 'synthetic_live', 'prev']) {
      expect(ids.has(id)).toBe(true)
    }
  })

  it('the job sets a bounded timeout so a stuck deploy does not run forever without rollback ever being reached', () => {
    const wf = loadWorkflow()
    expect(wf.jobs.deploy['timeout-minutes']).toBeGreaterThan(0)
    expect(wf.jobs.deploy['timeout-minutes']).toBeLessThanOrEqual(60)
  })
})

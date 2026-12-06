// Deployment cross-check gate: old problems must not repeat
// silently, known gaps must not be reported as PASS, and a new
// inventory feature must update the manifest in the same PR.
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateDeploymentCrossCheck } from '../../../scripts/check-deployment-cross-check.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const manifest = JSON.parse(readFileSync(path.join(root, 'docs/deployment-cross-check.json'), 'utf8'))
const inventoryText = readFileSync(path.join(root, 'docs/feature-inventory-checklist.md'), 'utf8')
const appText = readFileSync(path.join(root, 'src/App.jsx'), 'utf8')
const packageVersion = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version
const validate = (overrides = {}) =>
  validateDeploymentCrossCheck({
    manifest,
    inventoryText,
    appText,
    packageVersion,
    fileExists: (p) => existsSync(path.join(root, p)),
    ...overrides,
  })
const clone = () => JSON.parse(JSON.stringify(manifest))

describe('deployment cross-check gate (permanent)', () => {
  it('passes for the current manifest, inventory and version', () => {
    expect(validate()).toEqual([])
  })

  it('fails when a required journey row is missing', () => {
    const broken = clone()
    broken.rows = broken.rows.filter((row) => row.id !== 'css-applied')
    broken.counts.verified -= 1
    expect(validate({ manifest: broken }).join('\n')).toContain('missing required row: css-applied')
  })

  it('fails when a verified row loses its regression test or evidence', () => {
    const broken = clone()
    broken.rows.find((row) => row.id === 'returning-stale-cache-phone').regressionTests = []
    expect(validate({ manifest: broken }).join('\n')).toContain('verified row lacks a regression test')
  })

  it('fails on stale version, count drift and inventory drift', () => {
    const stale = clone()
    stale.updatedForVersion = '0.0.0'
    stale.counts.verified += 1
    stale.inventory.total += 1
    const errors = validate({ manifest: stale }).join('\n')
    expect(errors).toContain('stale checklist')
    expect(errors).toContain('counts.verified')
    expect(errors).toContain('inventory total')
  })

  it('fails when any route, lazy chunk, journey or core row is unmapped', () => {
    for (const key of ['inventoryItems', 'routes', 'lazyChunks', 'journeyMatrix', 'coreRows']) {
      const broken = clone()
      broken.coverage[key] = broken.coverage[key].slice(1)
      expect(validate({ manifest: broken }).join('\n')).toContain('unmapped item')
    }
  })

  it('keeps synthetic declined and never required', () => {
    const broken = clone()
    const synthetic = broken.rows.find((row) => row.id === 'synthetic-monitor')
    synthetic.required = true
    expect(validate({ manifest: broken }).join('\n')).toContain('synthetic-monitor must stay declined')
  })

  it('requires explicit known gaps for broken and unverified rows', () => {
    const broken = clone()
    delete broken.rows.find((row) => row.id === 'known-core-gaps').knownGap
    expect(validate({ manifest: broken }).join('\n')).toContain('lacks an explicit knownGap')
  })
})

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { materializeVisualBaselines } from './e2e-visual-baselines.mjs'

let dir

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = undefined
})

test('rejects stale base64 mirrors instead of silently replacing a visual baseline', () => {
  dir = mkdtempSync(join(tmpdir(), 'e2e-visual-baselines-'))
  const pngPath = join(dir, 'login-390.png')
  const encodedPath = `${pngPath}.b64`
  const committedPng = Buffer.from('committed visual baseline')
  const stalePng = Buffer.from('stale base64 snapshot')
  writeFileSync(pngPath, committedPng)
  writeFileSync(encodedPath, stalePng.toString('base64'))

  expect(() => materializeVisualBaselines(dir)).toThrow(/login-390\.png.*must contain identical PNG data/)
  expect(readFileSync(pngPath)).toEqual(committedPng)
})

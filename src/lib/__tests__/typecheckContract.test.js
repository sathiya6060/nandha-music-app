// TypeScript strict checkJS gate (v1.2.43, 17 Dec 2026) — gradual
// JS bug catch. The allowlist only grows: removing a file, or
// weakening strict/checkJs/noEmit to make CI green, fails here.
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const tsconfig = JSON.parse(
  readFileSync(path.join(root, 'tsconfig.json'), 'utf8').replace(/^\s*\/\/.*$/gm, ''),
)
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
const preDeploy = readFileSync(path.join(root, 'scripts/pre-deploy-check.sh'), 'utf8')

const PHASE1 = [
  'src/lib/toastId.js',
  'src/lib/guestGate.js',
  'src/lib/playlistOrder.js',
  'src/lib/trackUtils.js',
  'src/lib/coverUrl.js',
  'src/lib/sleepTimer.js',
  'src/lib/recentSearches.js',
  'src/lib/hiddenTracks.js',
]

describe('typecheck contract (strict checkJS, gradual)', () => {
  it('keeps strict + checkJs + noEmit on', () => {
    expect(tsconfig.compilerOptions.strict).toBe(true)
    expect(tsconfig.compilerOptions.checkJs).toBe(true)
    expect(tsconfig.compilerOptions.allowJs).toBe(true)
    expect(tsconfig.compilerOptions.noEmit).toBe(true)
  })

  it('allowlist keeps every phase-1 file and each file exists', () => {
    for (const file of PHASE1) {
      expect(tsconfig.files).toContain(file)
      expect(existsSync(path.join(root, file))).toBe(true)
    }
    expect(tsconfig.files.length).toBeGreaterThanOrEqual(PHASE1.length)
  })

  it('tsc runs in pre-deploy (CI + deploy gate) and as npm script', () => {
    expect(preDeploy).toContain('./node_modules/.bin/tsc --noEmit')
    expect(pkg.scripts.typecheck).toBe('tsc --noEmit')
    expect(pkg.devDependencies.typescript).toBeTruthy()
    expect(pkg.dependencies.typescript).toBeUndefined()
  })
})

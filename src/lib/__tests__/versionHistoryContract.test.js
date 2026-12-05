import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildVersionPayload } from '../../../scripts/releaseProvenance.mjs'

const root = new URL('../../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')
const readJson = (path) => JSON.parse(read(path))

describe('semantic version + version history contract', () => {
  it('keeps package, lockfile and latest changelog entry on one version', () => {
    const pkg = readJson('package.json')
    const lock = readJson('package-lock.json')
    const changelog = read('CHANGELOG.md')
    const latest = changelog.match(/^## \[(\d+\.\d+\.\d+)\]/m)?.[1]

    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/)
    expect(pkg.version).not.toBe('0.0.0')
    expect(lock.version).toBe(pkg.version)
    expect(lock.packages[''].version).toBe(pkg.version)
    expect(latest).toBe(pkg.version)
  })

  it('records the bump rule and proven PR52-57 history', () => {
    const changelog = read('CHANGELOG.md')

    expect(changelog).toContain('PATCH = bug fix')
    expect(changelog).toContain('MINOR = feature')
    expect(changelog).toContain('MAJOR = big change')
    expect(changelog).toContain('Every merge bumps')
    for (const pr of ['PR #52', 'PR #53', 'PR #55', 'PR #56', 'PR #57']) {
      expect(changelog).toContain(pr)
    }
  })

  it('puts the package version into generated version.json payloads', () => {
    const pkg = readJson('package.json')
    const payload = buildVersionPayload({
      version: pkg.version,
      buildId: 'build-1',
      builtAt: '2026-12-06T00:00:00.000Z',
      provenance: { commitSha: null, commitSource: 'unknown', dirty: null },
    })

    expect(payload.version).toBe(pkg.version)
    expect(read('scripts/write-version.mjs')).toContain('package.json')
    expect(() =>
      buildVersionPayload({
        version: 'latest',
        buildId: 'build-1',
        builtAt: '2026-12-06T00:00:00.000Z',
        provenance: { commitSha: null, commitSource: 'unknown', dirty: null },
      }),
    ).toThrow(/semantic version/)
  })

  it('shows the human version in Settings, not only the build id', () => {
    const settings = read('src/pages/Settings.jsx')

    expect(settings).toContain('data-testid="app-version"')
    expect(settings).toContain('versionInfo?.version')
    expect(settings).toContain('versionInfo?.buildId')
  })
})

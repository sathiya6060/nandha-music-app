import { describe, expect, it } from 'vitest'
import {
  buildVersionPayload,
  normaliseCommitSha,
  releaseNameFor,
  resolveCommitProvenance,
} from '../../../scripts/releaseProvenance.mjs'

const SHA = '12b15067789eacb7aa44f9adbb3b7943e10984a6'
const OTHER_SHA = 'b3f07f47a5cc15439d356aec743035b7b8ebbedf'

describe('release provenance', () => {
  it('normalises only full commit SHAs', () => {
    expect(normaliseCommitSha(SHA.toUpperCase())).toBe(SHA)
    expect(normaliseCommitSha(SHA.slice(0, 12))).toBeNull()
    expect(normaliseCommitSha('not-a-sha')).toBeNull()
    expect(normaliseCommitSha(null)).toBeNull()
  })

  it('prefers the explicit deploy override and rejects a bad one', () => {
    expect(
      resolveCommitProvenance({
        env: { NANDHA_COMMIT_SHA: SHA, GITHUB_SHA: OTHER_SHA },
      }),
    ).toEqual({ commitSha: SHA, commitSource: 'env', dirty: null })
    expect(() =>
      resolveCommitProvenance({ env: { NANDHA_COMMIT_SHA: 'abc123' } }),
    ).toThrow(/full 40-character/)
  })

  it('falls back through GitHub, Cloudflare, then local git', () => {
    expect(resolveCommitProvenance({ env: { GITHUB_SHA: SHA } }).commitSource).toBe(
      'github',
    )
    expect(
      resolveCommitProvenance({ env: { CF_PAGES_COMMIT_SHA: SHA } }).commitSource,
    ).toBe('cloudflare')
    expect(
      resolveCommitProvenance({
        env: {},
        runGit: (args) => (args[0] === 'rev-parse' ? `${SHA}\n` : ' M src/App.jsx\n'),
      }),
    ).toEqual({ commitSha: SHA, commitSource: 'git', dirty: true })
  })

  it('is honestly unknown without env or git', () => {
    expect(
      resolveCommitProvenance({
        env: {},
        runGit: () => {
          throw new Error('not a git checkout')
        },
      }),
    ).toEqual({ commitSha: null, commitSource: 'unknown', dirty: null })
  })

  it('builds the version payload Sentry and live checks share', () => {
    expect(releaseNameFor({ buildId: 'build-1', commitSha: SHA })).toBe(
      `nandha-music@${SHA}`,
    )
    expect(
      buildVersionPayload({
        version: '1.1.0',
        buildId: 'build-1',
        builtAt: '2026-12-05T00:00:00.000Z',
        provenance: { commitSha: null, commitSource: 'unknown', dirty: null },
      }),
    ).toEqual({
      version: '1.1.0',
      buildId: 'build-1',
      commitSha: null,
      release: 'nandha-music@unknown-build-1',
      builtAt: '2026-12-05T00:00:00.000Z',
      dirty: null,
      commitSource: 'unknown',
    })
  })
})

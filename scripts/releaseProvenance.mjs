// Release provenance for the permanent regression gate.
//
// A build must be traceable to the exact commit that produced it.
// The commit SHA is public (public repo), so it is safe to publish in
// version.json and to use as the Sentry release. Resolution order:
// explicit deploy override, GitHub Actions, Cloudflare Pages, local
// git, then an honest unknown. An invalid explicit override fails the
// build: wrong provenance is worse than no provenance.

const SHA_RE = /^[0-9a-f]{40}$/i
const VERSION_RE = /^\d+\.\d+\.\d+$/

export function normaliseVersion(value) {
  if (typeof value !== 'string') return null
  const version = value.trim()
  return VERSION_RE.test(version) ? version : null
}

export function normaliseCommitSha(value) {
  if (typeof value !== 'string') return null
  const sha = value.trim().toLowerCase()
  return SHA_RE.test(sha) ? sha : null
}

export function resolveCommitProvenance({ env = {}, runGit = null } = {}) {
  if (env.NANDHA_COMMIT_SHA != null && String(env.NANDHA_COMMIT_SHA).trim() !== '') {
    const commitSha = normaliseCommitSha(env.NANDHA_COMMIT_SHA)
    if (!commitSha) {
      throw new Error('NANDHA_COMMIT_SHA must be a full 40-character commit SHA')
    }
    return { commitSha, commitSource: 'env', dirty: null }
  }

  const githubSha = normaliseCommitSha(env.GITHUB_SHA)
  if (githubSha) return { commitSha: githubSha, commitSource: 'github', dirty: null }

  const cloudflareSha = normaliseCommitSha(env.CF_PAGES_COMMIT_SHA)
  if (cloudflareSha) {
    return { commitSha: cloudflareSha, commitSource: 'cloudflare', dirty: null }
  }

  if (runGit) {
    try {
      const commitSha = normaliseCommitSha(runGit(['rev-parse', 'HEAD']))
      if (commitSha) {
        let dirty = null
        try {
          dirty = String(runGit(['status', '--porcelain']) || '').trim() !== ''
        } catch {
          dirty = null
        }
        return { commitSha, commitSource: 'git', dirty }
      }
    } catch {
      // No git checkout (for example a source archive): fall through
      // to honest unknown provenance instead of failing the build.
    }
  }

  return { commitSha: null, commitSource: 'unknown', dirty: null }
}

export function releaseNameFor({ buildId, commitSha }) {
  return commitSha ? `nandha-music@${commitSha}` : `nandha-music@unknown-${buildId}`
}

export function buildVersionPayload({ version, buildId, builtAt, provenance }) {
  const semanticVersion = normaliseVersion(version)
  if (!semanticVersion) {
    throw new Error('package.json version must be a semantic version (x.y.z)')
  }
  return {
    version: semanticVersion,
    buildId,
    commitSha: provenance.commitSha,
    release: releaseNameFor({ buildId, commitSha: provenance.commitSha }),
    builtAt,
    dirty: provenance.dirty,
    commitSource: provenance.commitSource,
  }
}

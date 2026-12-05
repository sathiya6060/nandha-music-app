// Writes a fresh build id + release provenance on EVERY build so the
// running app can tell whether the live site has a newer deployment
// (see src/App.jsx version check) and so live version.json / Sentry
// can be tied to the exact commit. Runs as the `prebuild` script
// before `vite build`.
// Output: src/version.json (bundled into the app) + public/version.json
// (served live, fetched with cache: 'no-store').
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { buildVersionPayload, resolveCommitProvenance } from './releaseProvenance.mjs'

const packageJson = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
)
const buildId = `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`
const provenance = resolveCommitProvenance({
  env: process.env,
  runGit: (args) => {
    const options = {
      cwd: new URL('..', import.meta.url),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }
    if (args.length === 2 && args[0] === 'rev-parse' && args[1] === 'HEAD') {
      return execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], { ...options, shell: false })
    }
    if (args.length === 2 && args[0] === 'status' && args[1] === '--porcelain') {
      return execFileSync('/usr/bin/git', ['status', '--porcelain'], { ...options, shell: false })
    }
    throw new Error('unsupported git provenance command')
  },
})
const payload = buildVersionPayload({
  version: packageJson.version,
  buildId,
  builtAt: new Date().toISOString(),
  provenance,
})
const body = `${JSON.stringify(payload, null, 2)}\n`

writeFileSync(new URL('../src/version.json', import.meta.url), body)
writeFileSync(new URL('../public/version.json', import.meta.url), body)

// eslint-disable-next-line no-console
console.log(
  `[version] version=${payload.version} buildId=${buildId} commitSha=${payload.commitSha || 'unknown'} release=${payload.release}`,
)

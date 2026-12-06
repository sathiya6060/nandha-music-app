import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
const sw = readFileSync(join(root, 'public', 'sw.js'), 'utf8')
const entryOnlyRule = String.raw`/^\/assets\/index-[^/]+\.css$/`
if (!sw.includes(entryOnlyRule)) {
  throw new Error('Service worker CSS sentinel is not scoped to entry index CSS')
}

const assetsDir = join(root, 'dist', 'assets')
const cssFiles = readdirSync(assetsDir).filter((name) => name.endsWith('.css')).sort()
if (cssFiles.length === 0) throw new Error('No built CSS assets found')

for (const file of cssFiles) {
  const body = readFileSync(join(assetsDir, file), 'utf8')
  if (!body.trim()) throw new Error(`Built CSS asset is empty: ${file}`)
  const isEntryCss = file.startsWith('index-')
  if (isEntryCss && !body.includes('--nandha-css-ready')) {
    throw new Error(`Entry CSS lacks sentinel: ${file}`)
  }
  // Lazy CSS intentionally has no sentinel requirement. The actual
  // service-worker fetch dispatch for lazy chunks is regression-tested
  // in bootRecoveryContract.test.js; this post-build gate enumerates
  // every emitted CSS asset so a new chunk cannot be missed.
}
console.log(`built CSS service-worker contract: ${cssFiles.length} assets OK`)

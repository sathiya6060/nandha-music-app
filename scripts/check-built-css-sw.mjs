import { existsSync, readdirSync, readFileSync } from 'node:fs'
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

// Precache existence gate (16 Dec 2026): every APP_SHELL URL must map to
// a real file in dist/ (Pages serves '/' as dist/index.html, but the
// literal '/index.html' URL 404s live and atomic addAll killed SW
// install). A precache entry with no built file fails the build here,
// before deploy — it can never reach the console again.
const shellMatch = sw.match(/const APP_SHELL = \[([\s\S]*?)\]/)
if (!shellMatch) throw new Error('APP_SHELL not found in public/sw.js')
const shellEntries = [...shellMatch[1].matchAll(/'([^']+)'/g)].map((x) => x[1])
for (const entry of shellEntries) {
  if (entry.endsWith('.html')) {
    throw new Error(`APP_SHELL entry ${entry} is an .html URL — Pages 404s it live`)
  }
  const distPath =
    entry === '/'
      ? join(root, 'dist', 'index.html')
      : join(root, 'dist', entry.replace(/^\//, ''))
  if (!existsSync(distPath)) {
    throw new Error(`APP_SHELL entry ${entry} has no built file at ${distPath}`)
  }
}
if (!existsSync(join(root, 'dist', 'favicon.ico'))) {
  throw new Error('dist/favicon.ico missing — browsers will 404 it')
}
console.log(`SW precache gate: ${shellEntries.length} entries exist in dist/, favicon.ico present`)

// Shell asset existence gate (16 Dec 2026 console screenshot):
// fonts.css + boot-guard.css 404ed live while the files existed in
// dist/ — smoke never fetched them, so nothing caught it. Every
// local href/src in the built shell (stylesheets, preload font,
// icons, manifest, script) must map to a real dist/ file, and the
// post-deploy smoke fetches each one live (smoke-test.mjs).
const shellHtml = readFileSync(join(root, 'dist', 'index.html'), 'utf8')
const shellAssets = [...shellHtml.matchAll(/(?:href|src)="(\/[^"#?]+)"/g)]
  .map((x) => x[1])
  .filter((u) => !u.endsWith('.html'))
for (const asset of new Set(shellAssets)) {
  const distPath = join(root, 'dist', asset.replace(/^\//, ''))
  if (!existsSync(distPath)) {
    throw new Error(`Shell asset ${asset} has no built file at ${distPath} — it will 404 in the console`)
  }
}
console.log(`shell asset gate: ${new Set(shellAssets).size} local assets exist in dist/`)

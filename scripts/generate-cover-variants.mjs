// Writes the shipped 400px WebP card variants (coverVariantsData.mjs)
// into public/assets/covers/ so Vite copies them to dist. Runs from
// prebuild/predev; generated .webp files are gitignored.
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { COVER_VARIANTS } from './coverVariantsData.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'public/assets/covers')
mkdirSync(dir, { recursive: true })
for (const [name, base64] of Object.entries(COVER_VARIANTS)) {
  writeFileSync(path.join(dir, name), Buffer.from(base64, 'base64'))
}

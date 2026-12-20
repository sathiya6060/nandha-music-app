// Playwright global setup: materialize visual baselines from their
// committed base64 twins. The GitHub connector push path is
// text-only, so PNG baselines travel as .png.b64 and are decoded
// here before any test runs (CI and local behave identically).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export function materializeVisualBaselines(
  dir = fileURLToPath(new URL('../e2e/visual-baselines/', import.meta.url)),
) {
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.png.b64')) continue
    const png = Buffer.from(readFileSync(join(dir, name), 'utf8').trim(), 'base64')
    const pngPath = join(dir, name.slice(0, -4))
    if (existsSync(pngPath) && !readFileSync(pngPath).equals(png)) {
      throw new Error(`Visual baseline mismatch: ${name.slice(0, -4)} and ${name} must contain identical PNG data`)
    }
    writeFileSync(pngPath, png)
  }
}

export default function globalSetup() {
  materializeVisualBaselines()
}

// Playwright global setup: materialize visual baselines from their
// committed base64 twins. The GitHub connector push path is
// text-only, so PNG baselines travel as .png.b64 and are decoded
// here before any test runs (CI and local behave identically).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export default function materializeVisualBaselines() {
  const dir = new URL('../e2e/visual-baselines/', import.meta.url).pathname
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.png.b64')) continue
    const png = Buffer.from(readFileSync(join(dir, name), 'utf8').trim(), 'base64')
    writeFileSync(join(dir, name.slice(0, -4)), png)
  }
}

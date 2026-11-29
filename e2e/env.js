// Shared E2E env helper — read VITE_* values from process.env or
// the repo-root .env (CI has no .env, so callers skip there).
import { readFileSync, existsSync } from 'node:fs'

export function envValue(name) {
  if (process.env[name]) return process.env[name]
  const envPath = new URL('../.env', import.meta.url)
  if (!existsSync(envPath)) return null
  const line = readFileSync(envPath, 'utf8')
    .split('\n')
    .find((l) => l.startsWith(`${name}=`))
  return line ? line.slice(name.length + 1).trim() : null
}

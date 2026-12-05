// Security source scan (owner order 5 Dec 2026 22:54 IST).
// Permanent gate: dangerous DOM/eval sinks and hardcoded secrets
// must never enter the client source. React escapes text by
// default; these sinks are how XSS would come back.
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = new URL('../../../', import.meta.url).pathname

function sourceFiles(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) {
      if (entry !== '__tests__') out.push(...sourceFiles(path))
    } else if (/\.(js|jsx)$/.test(entry)) {
      out.push(path)
    }
  }
  return out
}

const files = sourceFiles(join(ROOT, 'src'))
const read = (f) => readFileSync(f, 'utf8')

describe('security source scan', () => {
  it('no dangerouslySetInnerHTML / innerHTML / outerHTML / document.write sinks', () => {
    const offenders = files.filter((f) =>
      /dangerouslySetInnerHTML|\.innerHTML\s*=|\.outerHTML\s*=|document\.write|insertAdjacentHTML/.test(read(f)),
    )
    expect(offenders).toEqual([])
  })

  it('no eval / Function constructor / string timers', () => {
    const offenders = files.filter((f) =>
      /\beval\s*\(|new Function\s*\(|setTimeout\s*\(\s*['"]|setInterval\s*\(\s*['"]/.test(read(f)),
    )
    expect(offenders).toEqual([])
  })

  it('no hardcoded secrets or private keys in client source', () => {
    const offenders = files.filter((f) => {
      const text = read(f)
      return (
        /BEGIN (RSA |EC )?PRIVATE KEY/.test(text) ||
        /service_role["']?\s*[:=]\s*["'][A-Za-z0-9._-]{20,}/.test(text) ||
        /SUPABASE_SERVICE_ROLE_KEY\s*=\s*\S+/.test(text) ||
        /(api[_-]?key|secret|password)\s*[:=]\s*["'][A-Za-z0-9._-]{24,}["']/i.test(text)
      )
    })
    expect(offenders).toEqual([])
  })

  it('no javascript: URLs constructed in client source', () => {
    const offenders = files.filter((f) => /["'`]javascript:/i.test(read(f)))
    expect(offenders).toEqual([])
  })
})

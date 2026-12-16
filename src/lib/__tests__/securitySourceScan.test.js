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

describe('injection + sanitization gate (17 Dec 2026)', () => {
  const readRoot = (p) => readFileSync(join(ROOT, p), 'utf8')
  const walk = (dir, ext) => {
    const out = []
    for (const e of readdirSync(join(ROOT, dir))) {
      const p = join(dir, e)
      if (statSync(join(ROOT, p)).isDirectory()) out.push(...walk(p, ext))
      else if (ext.test(e)) out.push(p)
    }
    return out
  }

  it('edge + Pages Functions: no DOM/eval sinks', () => {
    const files = [...walk('functions', /\.js$/), ...walk('supabase/functions', /\.ts$/)]
    const bad = files.filter((f) =>
      /dangerouslySetInnerHTML|\.innerHTML\s*=|\beval\s*\(|new Function\s*\(/.test(readRoot(f)),
    )
    expect(bad).toEqual([])
  })

  it('PostgREST .or() interpolation only allowlisted validated vars', () => {
    // .or() string is parsed (comma = OR). Interpolating raw user
    // input = filter injection. Only vars validated by regex
    // (SLUG_RE/TRACK_FILE_RE/UUID) or server-generated may appear.
    const allowed = new Set(['slug', 'path', 'key', 'track', 'nowIso', 'today', 'userId'])
    const offenders = []
    for (const f of walk('supabase/functions', /\.ts$/)) {
      for (const m of readRoot(f).matchAll(/\.or\(\s*`([^`]*)`/g)) {
        for (const v of m[1].matchAll(/\$\{(\w+)\}/g)) {
          if (!allowed.has(v[1])) offenders.push(`${f}:${v[1]}`)
        }
      }
    }
    expect(offenders).toEqual([])
    const edge = readRoot('supabase/functions/get-audio-url/index.ts')
    expect(edge).toContain('SLUG_RE = /^[a-z0-9][a-z0-9-]{0,79}$/')
    expect(edge).toContain('TRACK_FILE_RE')
  })

  it('SQL migrations: no dynamic EXECUTE with concatenated input', () => {
    const bad = []
    for (const f of walk('supabase/migrations', /\.sql$/)) {
      for (const line of readRoot(f).split('\n')) {
        if (/^\s*execute\s/i.test(line) && line.includes('||')) bad.push(`${f}:${line.trim()}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('search RPC escapes ILIKE wildcards (%, _, backslash)', () => {
    const sql = readRoot('supabase/migrations/035_search_release_gate_and_misses_retention.sql')
    expect(sql).toContain(String.raw`replace(replace(replace(v_query, '\', '\\'), '%', '\%'), '_', '\_')`)
    expect(sql).toContain(String.raw`escape '\'`)
  })

  it('prerender middleware escapes HTML + JSON-LD script break-out', () => {
    const mw = readRoot('functions/_middleware.js')
    expect(mw).toContain("replaceAll('&', '&amp;')")
    expect(mw).toContain("replaceAll('<', '&lt;')")
    expect(mw).toContain("replaceAll('<', '\\\\u003c')")
  })
})

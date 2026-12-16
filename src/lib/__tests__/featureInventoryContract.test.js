// Permanent gate (Sathiya, 6 Dec 2026): everything in current code
// must be inventoried in docs/feature-inventory-checklist.md.
// A new route/page/admin screen/lib service/player module/Edge
// Function/workflow/migration that is not added to the checklist
// fails CI. Coverage 100% != all PASS; evidence status lives in the
// core/enterprise checklists.
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const inventory = readFileSync(path.join(root, 'docs/feature-inventory-checklist.md'), 'utf8')
const listed = (token) => inventory.includes(`\`${token}\``)

function filesIn(dir, exts) {
  return readdirSync(path.join(root, dir), { withFileTypes: true })
    .filter((e) => e.isFile() && exts.some((x) => e.name.endsWith(x)))
    .map((e) => e.name)
}

describe('feature inventory checklist coverage (permanent gate)', () => {
  it('lists every route in App.jsx', () => {
    const app = readFileSync(path.join(root, 'src/App.jsx'), 'utf8')
    const routes = [...new Set([...app.matchAll(/path="([^"]*)"/g)].map((m) => m[1]))]
    expect(routes.length).toBeGreaterThan(0)
    expect(routes.filter((r) => !listed(r))).toEqual([])
  })

  it('lists every page, admin screen, lib service and player module', () => {
    const items = [
      ...filesIn('src/pages', ['.jsx']),
      ...filesIn('src/pages/legal', ['.jsx']).map((f) => `legal/${f}`),
      ...filesIn('src/admin', ['.jsx']),
      ...filesIn('src/lib', ['.js', '.jsx']),
      ...filesIn('src/player', ['.js', '.jsx']),
    ]
    expect(items.filter((i) => !listed(i))).toEqual([])
  })

  it('lists every component, e2e spec, script, locale and Pages Function', () => {
    // v1.2.39: declare-gate extended to all places — a new file in
    // any of these dirs that is not inventoried fails CI, same as
    // routes/migrations (owner: protection gate all possible places).
    const fnFiles = []
    const walk = (dir) => {
      for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
        if (e.isDirectory()) walk(`${dir}/${e.name}`)
        else if (e.name.endsWith('.js')) fnFiles.push(e.name)
      }
    }
    walk('functions')
    const items = [
      ...filesIn('src/components', ['.jsx']),
      ...filesIn('e2e', ['.spec.js']),
      ...filesIn('scripts', ['.mjs', '.js', '.sh']),
      ...filesIn('src/locales', ['.js']),
      ...fnFiles,
    ]
    expect(items.length).toBeGreaterThan(0)
    expect(items.filter((i) => !listed(i))).toEqual([])
  })

  it('lists every Edge Function, workflow and migration', () => {
    const funcs = readdirSync(path.join(root, 'supabase/functions'), { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name !== '_shared')
      .map((e) => e.name)
    const items = [
      ...funcs,
      ...filesIn('.github/workflows', ['.yml', '.yaml']),
      ...filesIn('supabase/migrations', ['.sql']),
    ]
    expect(items.filter((i) => !listed(i))).toEqual([])
  })

  it('keeps the returning stale-SW and deployment-update journeys', () => {
    for (const phrase of [
      'stale/corrupt service-worker cache',
      'Corrupt cached JavaScript',
      'reloads exactly once',
      'preserves login, queue and track position',
      'whenever a new feature',
    ]) {
      expect(inventory.toLowerCase()).toContain(phrase.toLowerCase())
    }
  })
})

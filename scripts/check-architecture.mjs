// Architecture layer-violation gate (v1.2.47, Navidrome-level).
// Layers: functions (edge) and src (app) are isolated; lib is below
// components; components are below pages; scripts stay standalone.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname, normalize } from 'node:path'

const RULES = [
  { from: 'functions/', forbid: ['src/'], why: 'edge functions must not import app code' },
  { from: 'src/lib/', forbid: ['src/components/', 'src/pages/'], why: 'lib is below components/pages' },
  { from: 'src/components/', forbid: ['src/pages/'], why: 'components are below pages' },
  { from: 'src/', forbid: ['functions/'], why: 'app code must not import edge functions' },
  { from: 'scripts/check-', forbid: ['src/'], why: 'gate scripts stay standalone' }, { from: 'scripts/seo-gate.mjs', forbid: ['src/'], why: 'gate scripts stay standalone' }, { from: 'scripts/api-status-gate.mjs', forbid: ['src/'], why: 'gate scripts stay standalone' },
]
const ROOTS = ['functions', 'src', 'scripts']
let violations = 0
let scanned = 0

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) { if (name !== 'node_modules') walk(p) }
    else if (/\.(js|jsx|mjs|ts|tsx)$/.test(name)) check(p.replaceAll('\\', '/'))
  }
}
function check(file) { if (file.includes('__tests__') || file.includes('.test.')) return;
  scanned += 1
  const text = readFileSync(file, 'utf8')
  const specs = [...text.matchAll(/(?:from|import|require\()\s*['"]([^'"]+)['"]/g)].map((m) => m[1])
  for (const spec of specs) {
    if (!spec.startsWith('.')) continue
    const target = normalize(join(dirname(file), spec)).replaceAll('\\', '/')
    for (const rule of RULES) {
      if (!file.startsWith(rule.from)) continue
      for (const bad of rule.forbid) {
        if (target === bad.slice(0, -1) || target.startsWith(bad)) {
          console.error('ARCH FAIL', file, '->', target, '(' + rule.why + ')')
          violations += 1
        }
      }
    }
  }
}
for (const root of ROOTS) walk(root)
console.log('architecture gate:', scanned, 'files scanned,', violations, 'layer violations')
if (violations > 0) process.exit(1)

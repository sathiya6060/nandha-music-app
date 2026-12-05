// No-skip gate for the CORE Playwright suite (owner order
// 5 Dec 2026: "Playwright test la yathuma skip pana kudthu, 100%
// test pananum" — nothing may skip, test 100%).
//
// Reads the JSON reporter output of the core run and FAILS if any
// test was skipped, or if no tests ran at all (an empty run must
// never read as green). Live-backend proof lives in the synthetic
// config, which fails loudly without secrets — it is not part of
// this gate and must never be used to hide a core skip.
import { readFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'

// Only the Playwright JSON report under test-results/ may be read —
// a CLI argument must never turn this gate into a file reader.
const allowedRoot = resolve(process.cwd(), 'test-results')
const path = resolve(process.cwd(), process.argv[2] || 'test-results/e2e-results.json')
if (!path.startsWith(allowedRoot + sep)) {
  console.error('no-skip gate: report path must stay under test-results/')
  process.exit(1)
}
let report
try {
  report = JSON.parse(readFileSync(path, 'utf8'))
} catch (error) {
  console.error(`no-skip gate: cannot read ${path} (${error.message})`)
  process.exit(1)
}

const skipped = []
let total = 0
function walk(suite) {
  for (const spec of suite.specs || []) {
    for (const result of spec.tests || []) {
      total += 1
      if (result.status === 'skipped') skipped.push(spec.title)
    }
  }
  for (const child of suite.suites || []) walk(child)
}
for (const suite of report.suites || []) walk(suite)

if (total === 0) {
  console.error('no-skip gate: 0 tests ran — refusing to call that green')
  process.exit(1)
}
if (skipped.length > 0) {
  console.error(`no-skip gate: ${skipped.length} skipped test(s) in the core suite:`)
  for (const title of skipped) console.error(`  - ${title}`)
  console.error('Convert each skip to a real mock-backend test, or move it to the fail-loud synthetic config.')
  process.exit(1)
}
console.log(`no-skip gate: ${total} tests, 0 skipped`)

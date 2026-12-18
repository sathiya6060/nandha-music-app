// Coverage floor gate (v1.2.47). Ratchet floors: raise only, never lower
// without a documented reason. Reads coverage/coverage-summary.json
// produced by vitest --coverage (json-summary reporter).
import { existsSync, readFileSync } from 'node:fs'

const FLOORS = { lines: 20, statements: 20, functions: 20, branches: 15 }
const path = 'coverage/coverage-summary.json'
if (!existsSync(path)) {
  console.error('COVERAGE FAIL summary missing:', path)
  process.exit(1)
}
const total = JSON.parse(readFileSync(path, 'utf8')).total
let failures = 0
for (const [metric, floor] of Object.entries(FLOORS)) {
  const pct = total[metric].pct
  const ok = pct >= floor
  console.log('coverage', metric, pct + '%', 'floor', floor + '%', ok ? 'OK' : 'FAIL')
  if (!ok) failures += 1
}
if (failures > 0) process.exit(1)

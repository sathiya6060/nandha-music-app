// API contract gate (v1.2.47): OpenAPI lint + breaking-change diff.
// Fails if docs/openapi.yaml is malformed, or if any operation / required
// field from docs/api-contract-baseline.json disappears (breaking change).
import { readFileSync } from 'node:fs'

const yaml = readFileSync('docs/openapi.yaml', 'utf8')
const baseline = JSON.parse(readFileSync('docs/api-contract-baseline.json', 'utf8'))
let failures = 0
const fail = (msg) => { console.error('API CONTRACT FAIL', msg); failures += 1 }

if (!/^openapi: 3\./m.test(yaml)) fail('openapi version must be 3.x')
if (!/^info:/m.test(yaml)) fail('info block missing')
if (!/^  title: .+/m.test(yaml)) fail('info.title missing')
if (!/^  version: .+/m.test(yaml)) fail('info.version missing')
if (!/^paths:/m.test(yaml)) fail('paths block missing')

const operations = new Set()
let currentPath = null
for (const line of yaml.split('\n')) {
  const pathMatch = line.match(/^  (\/\S+):$/)
  if (pathMatch) { currentPath = pathMatch[1]; continue }
  const methodMatch = line.match(/^    (get|post|put|patch|delete):$/)
  if (methodMatch && currentPath) operations.add(methodMatch[1].toUpperCase() + ' ' + currentPath)
}
if (operations.size === 0) fail('no operations parsed')
const operationIds = [...yaml.matchAll(/^      operationId: (\S+)$/gm)].map((m) => m[1])
if (operationIds.length !== operations.size) fail('every operation needs an operationId (' + operationIds.length + '/' + operations.size + ')')
if (new Set(operationIds).size !== operationIds.length) fail('duplicate operationId')

for (const op of baseline.operations) {
  if (!operations.has(op)) fail('breaking change: operation removed ' + op)
}
for (const [op, fields] of Object.entries(baseline.requiredRequestFields)) {
  for (const field of fields) {
    if (!new RegExp('^\\s+- ' + field + '$', 'm').test(yaml)) fail('breaking change: required request field removed ' + op + ' ' + field)
  }
}
for (const [op, fields] of Object.entries(baseline.requiredResponseFields)) {
  for (const field of fields) {
    if (!new RegExp('^\\s+- ' + field + '$', 'm').test(yaml)) fail('breaking change: required response field removed ' + op + ' ' + field)
  }
}
console.log('api contract gate:', operations.size, 'operations, baseline', baseline.operations.length, 'operations,', failures, 'failures')
if (failures > 0) process.exit(1)

// Enforcement gate (16 Dec 2026): rules live in repo, not memory only.
// Removing the checklist/enforcement/redis gates fails CI.
import { describe, expect, it } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const read = (p) => readFileSync(path.join(root, p), 'utf8')
describe('enforcement contract', () => {
  it('6docs + checklist + enforcement exist', () => {
    for (const f of ['01-PRD.md','02-TRD.md','03-App-Flow.md','04-Design-Brief.md','05-Backend-Schema-ERD.md','06-Implementation-Plan.md','CHECKLIST.md','ENFORCEMENT.md']) {
      expect(existsSync(path.join(root, 'docs/6docs', f)), f).toBe(true)
    }
    expect(read('docs/6docs/CHECKLIST.md')).toContain('Redis')
    expect(read('docs/6docs/ENFORCEMENT.md')).toContain('Silent disconnect')
  })
  it('redis silent-fallback gates exist', () => {
    expect(read('scripts/smoke-test.mjs')).toContain('redis heartbeat')
    expect(read('scripts/check-production-config.mjs')).toContain('Upstash Redis PING')
    expect(read('src/lib/redisGuard.js')).toContain('reportRedisFailure')
    expect(read('src/admin/lib/adminHealth.js')).toContain('checkRedisHealth')
  })
})

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// Regression lock (22 Dec 2026): synthetic run 51123683638 logged 403 from
// /functions/v1/redis-cache because redisGuard.js bumped to nandha-cache-v2
// while redis-cache Edge Function still allowlisted nandha-cache-v1:home.
describe('redis-cache HOME_KEY matches redisGuard.js', () => {
  it('Edge Function HOME_KEY equals client REDIS_PREFIX + home', () => {
    const edge = readFileSync('supabase/functions/redis-cache/index.ts', 'utf8')
    const client = readFileSync('src/lib/redisGuard.js', 'utf8')
    const em = edge.match(/const HOME_KEY = "([^"]+)";/)
    const cm = client.match(/const REDIS_PREFIX = '([^']+)';/)
    expect(em, 'HOME_KEY in redis-cache/index.ts').not.toBeNull()
    expect(cm, 'REDIS_PREFIX in redisGuard.js').not.toBeNull()
    expect(em[1]).toBe(`${cm[1]}home`)
  })
})
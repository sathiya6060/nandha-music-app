// scripts/check-production-config.mjs must fail a build that would ship
// signup without Turnstile (the v1.2.4 production miss) or without Supabase.
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function run(js) {
  const dir = mkdtempSync(join(tmpdir(), 'cfg-'))
  mkdirSync(join(dir, 'assets'))
  writeFileSync(join(dir, 'assets', 'index-x.js'), js)
  return spawnSync(process.execPath, ['scripts/check-production-config.mjs', dir], { encoding: 'utf8' })
}
const SUPA = 'const u="https://abcdefghijklmnop.supabase.co";'
const KEY = 'const k="0x4AAAAAAABBBBBBCCCCCCDDDD";'

describe('check-production-config', () => {
  it('passes with Supabase URL and Turnstile site key', () => {
    const r = run(SUPA + KEY)
    expect(r.status).toBe(0)
  })
  it('fails when the Turnstile site key is missing', () => {
    const r = run(SUPA)
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/Turnstile site key/)
  })
  it('fails when the Supabase URL is missing', () => {
    const r = run(KEY)
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/Supabase/)
  })
  it('fails with only a Turnstile test key', () => {
    const r = run(SUPA + 'const k="0x1AAAAAAABBBBBBCCCCCCDDDD";')
    expect(r.status).toBe(1)
  })
})

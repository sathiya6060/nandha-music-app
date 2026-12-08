// scripts/check-production-config.mjs must fail a build that would ship
// signup without the Turnstile key / Supabase URL the deploy declares (the
// v1.2.4 production miss), or with a Turnstile test key. The script reads
// <its own folder>/../dist/assets, so each case runs a COPY of it inside a
// throwaway directory tree.
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const URL_OK = 'https://abcdefghijklmnop.supabase.co'
const KEY_OK = '0x4AAAAAAABBBBBBCCCCCCDDDD'

function run(js, env = { EXPECTED_SUPABASE_URL: URL_OK, EXPECTED_TURNSTILE_SITE_KEY: KEY_OK }) {
  const root = mkdtempSync(join(tmpdir(), 'cfg-'))
  mkdirSync(join(root, 'scripts'))
  mkdirSync(join(root, 'dist', 'assets'), { recursive: true })
  copyFileSync('scripts/check-production-config.mjs', join(root, 'scripts', 'check-production-config.mjs'))
  writeFileSync(join(root, 'dist', 'assets', 'index-x.js'), js)
  return spawnSync(process.execPath, [join(root, 'scripts', 'check-production-config.mjs')], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, ...env },
  })
}
const SUPA = `const u="${URL_OK}";`
const KEY = `const k="${KEY_OK}";`

describe('check-production-config', () => {
  it('passes when the bundle has exactly the declared Supabase URL and Turnstile key', () => {
    expect(run(SUPA + KEY).status).toBe(0)
  })
  it('fails when the Turnstile site key is missing from the bundle', () => {
    const r = run(SUPA)
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/Turnstile site key/)
  })
  it('fails when the bundle has a DIFFERENT Turnstile key than declared', () => {
    const r = run(SUPA + 'const k="0x4ZZZZZZZZZZZZZZZZZZZZZZ";')
    expect(r.status).toBe(1)
  })
  it('fails when the Supabase URL is missing or different', () => {
    expect(run(KEY).status).toBe(1)
    expect(run('const u="https://otherprojectxyz.supabase.co";' + KEY).status).toBe(1)
  })
  it('fails when a Turnstile test key is also present', () => {
    const r = run(SUPA + KEY + 'const t="0x1AAAAAAABBBBBBCCCCCCDDDD";')
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/TEST key/)
  })
  it('fails when the deploy does not declare the expected values', () => {
    const r = run(SUPA + KEY, {})
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/EXPECTED_SUPABASE_URL is not set/)
  })
  it('rejects a declared test key', () => {
    const r = run(SUPA, { EXPECTED_SUPABASE_URL: URL_OK, EXPECTED_TURNSTILE_SITE_KEY: '0x1AAAAAAABBBBBBCCCCCCDDDD' })
    expect(r.status).toBe(1)
  })
})

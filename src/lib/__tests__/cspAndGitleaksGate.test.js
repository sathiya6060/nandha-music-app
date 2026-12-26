import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

describe('CSP exact Sentry host & gitleaks triage gate (22 Dec 2026)', () => {
  it('public/_headers pins the exact Sentry ingest host with no *.ingest wildcard', () => {
    const h = readFileSync('public/_headers', 'utf8')
    expect(h).not.toContain('https://*.ingest.sentry.io')
    expect(h).not.toContain('https://*.ingest.us.sentry.io')
    expect(h).toContain('https://o4512536796069888.ingest.us.sentry.io')
    expect(h).toContain('report-to csp-endpoint')
    expect(h).not.toContain('report-uri ')
  })

  it('.gitleaksignore lists only exact SHA-pinned fingerprints (no glob bypass)', () => {
    const gl = readFileSync('.gitleaksignore', 'utf8')
    const entries = gl.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    expect(entries.length).toBe(10)
    for (const e of entries) {
      expect(e).toMatch(/^[0-9a-f]{40}:.+:generic-api-key:\d+$/)
      expect(e).not.toContain('*')
    }
  })
})
// Regression gate for the 11 SonarCloud issues found on PR #71.
// These are source contracts because the affected files are standalone
// ops scripts/workflows; behavior is also exercised by the smoke/auth
// scripts themselves in CI and the monitor workflow.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = new URL('../../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

describe('PR #71 Sonar fixes stay fixed', () => {
  it('deploy workflow parses the Cloudflare response without executing it', () => {
    const deploy = read('.github/workflows/deploy.yml')
    expect(deploy).toContain("jq -r '.result.canonical_deployment.id // empty'")
    expect(deploy).not.toContain('node -e')
  })

  it('auth-settings check cannot be aimed at an arbitrary site', () => {
    const script = read('scripts/check-auth-settings.mjs')
    expect(script).toContain("const PRODUCTION_SITE = 'https://nandhamusic.pages.dev'")
    expect(script).toContain('stripTrailingSlashes(site) !== PRODUCTION_SITE')
    expect(script).toContain('fetch(PRODUCTION_SITE)')
    expect(script).not.toContain('fetch(site)')
    // Remote booleans are coerced before logging (log-injection gate).
    expect(script).toContain('const emailEnabled = s.external?.email === true')
    expect(script).toContain('const autoConfirm = s.mailer_autoconfirm === true')
  })

  it('auth-settings check scans lazy chunks for Turnstile (monitor false-fail gate)', () => {
    // Site key is in the entry bundle; the Turnstile script URL is in
    // the lazy TurnstileWidget chunk. Requiring both in the entry file
    // false-failed the Monitor workflow while live CAPTCHA was wired.
    const script = read('scripts/check-auth-settings.mjs')
    expect(script).toContain('foundScript')
    expect(script).toContain('foundKey')
    expect(script).toContain('const found = foundScript && foundKey')
    expect(script).not.toContain("js.includes('challenges.cloudflare.com/turnstile') && hasTurnstileSiteKey(js)")
  })

  it('smoke test sanitizes remote values before logging them', () => {
    const script = read('scripts/smoke-test.mjs')
    expect(script).toContain('function safeLogValue(value)')
    expect(script).toContain('const message = safeLogValue(err.message)')
    expect(script).toContain('safeLogValue(v.version)')
    expect(script).toContain('safeLogValue(v.buildId)')
    expect(script).toContain('function isVersion(value)')
  })

  it('restore drill uses bash conditional tests', () => {
    const script = read('scripts/restore-drill.sh')
    expect(script).toContain('[[ -f "$f" ]]')
    expect(script).toContain('[[ "$missing" = 0 ]]')
  })
})

// Permanent gate (17 Dec 2026): free security scan workflow must keep
// all tools, own-site-only hardcoded targets, real fail gates and
// SHA-pinned actions. Removing/weakening a scanner fails CI.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const wf = readFileSync(path.join(root, '.github/workflows/security-scan.yml'), 'utf8')
const rules = readFileSync(path.join(root, '.zap/rules.tsv'), 'utf8')

describe('security scan workflow contract', () => {
  it('keeps ZAP, Nuclei, Trivy, Semgrep, Gitleaks and k6 jobs', () => {
    for (const token of [
      'zaproxy/action-baseline@',
      'projectdiscovery/nuclei-action@',
      'aquasecurity/trivy-action@',
      'semgrep/semgrep',
      'gitleaks/gitleaks-action@',
      'grafana/k6',
      'lycheeverse/lychee-action@',
      'projectdiscovery/katana',
      'ffuf/ffuf',
      'sqlmap',
      'hahwul/dalfox',
      'e2e/a11y.spec.js',
      'check:bundle-size',
    ]) {
      expect(wf).toContain(token)
    }
  })

  it('scans own site only, hardcoded (no variable/input target)', () => {
    expect(wf).toContain('https://gate-preview.nandhamusic.pages.dev')
    expect(wf).not.toMatch(/target:\s*\$\{\{/)
    expect(wf).not.toMatch(/-u\s+\$\{\{/)
    expect(wf).not.toContain('workflow_dispatch:\n    inputs')
    // bug-hunting tools: own site, rate-limited, detection-only
    expect(wf).toContain('-fs fqdn')
    expect(wf).toContain('-rl 10')
    expect(wf).toContain('-rate 10')
    expect(wf).toContain('--level=1 --risk=1')
    expect(wf).not.toMatch(/--dump|--dbs|--tables|--os-shell/)
  })

  it('every gate really fails (no silent pass)', () => {
    expect(wf).toContain("exit-code: '1'") // trivy
    expect(wf).toContain('--severity ERROR --error') // semgrep
    expect(wf).toContain('fail_action: true') // zap
    expect(wf).toContain('nuclei-findings.jsonl') // nuclei jsonl gate
    expect(wf).toContain('http_req_failed') // k6 thresholds
    expect(rules).toContain('FAIL')
    expect(wf).toContain('ffuf-findings.json') // ffuf json gate
    expect(wf).toContain('is vulnerable') // sqlmap log gate
    expect(wf).toContain('katana-urls.txt') // katana scope gate
    expect(wf).toContain('dalfox.log') // dalfox PoC gate
    expect(wf).toContain('--workers 5 --delay 100')
  })

  it('actions are SHA-pinned and permissions are read-only', () => {
    const uses = [...wf.matchAll(/uses:\s*(\S+)@(\S+)/g)]
    expect(uses.length).toBeGreaterThan(0)
    for (const [, , ref] of uses) expect(ref).toMatch(/^[0-9a-f]{40}$/)
    expect(wf).toContain('contents: read')
    expect(wf).not.toContain('contents: write')
  })

  it('runs on PR, push, weekly schedule and manual dispatch', () => {
    for (const token of ['pull_request:', 'push:', 'schedule:', 'workflow_dispatch:']) {
      expect(wf).toContain(token)
    }
  })
})

// Anti-issue-loop chain contract (22 Dec 2026, owner order: add the
// standard chain WITH existing tools, check/prove it).
// Existing tools kept: Actions CI, CodeQL, Dependabot, Gitleaks, Stryker
// weekly, Lighthouse, ZAP preview-only, Sonar, CODEOWNERS+R3, R4,
// architecture/doc-vs-live/CLS gates. This test guards the NEW links so
// they cannot be silently removed/weakened:
//   1. Issue forms (regression intake, required fields, labels)
//   2. PR template anti-loop proof fields
//   3. DB RLS anti-loop SQL gate (runs in existing CI sql job)
//   4. Workflow hardening: every action SHA-pinned, permissions present,
//      no pull_request_target, timeouts (actionlint/zizmor subset;
//      full tools need a new workflow file — see docs/6docs/08-Gate-Rules.md)
//   5. Dependabot github-actions ecosystem (SHA pins stay fresh)
//   6. Monitor heartbeat workflow + alert threshold logic
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { heartbeatAlert, fallbackAlert, playP95Alert } from '../alertRules.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

describe('anti-loop intake: issue forms + PR template', () => {
  it('regression form requires buildId, recurrence, gate-missing; labels set', () => {
    const form = read('.github/ISSUE_TEMPLATE/regression.yml')
    for (const label of ['regression', 'repeat', 'gate-missing']) {
      expect(form).toContain(`"${label}"`)
    }
    expect(form).toContain('Live version / buildId')
    expect(form).toContain('Recurrence count')
    expect(form).toContain('Which gate should have caught this')
    expect((form.match(/required: true/g) || []).length).toBeGreaterThanOrEqual(6)
  })

  it('bug form + blank issues disabled', () => {
    const bug = read('.github/ISSUE_TEMPLATE/bug.yml')
    expect(bug).toContain('Steps to reproduce')
    expect(bug).toContain('Expected behaviour')
    expect(read('.github/ISSUE_TEMPLATE/config.yml')).toContain('blank_issues_enabled: false')
  })

  it('PR template carries anti-loop proof fields + R3/R4 lines kept', () => {
    const tpl = read('.github/pull_request_template.md')
    for (const field of [
      'Root cause:',
      'Regression test name',
      'Forced-failure proof',
      'Gate added/updated',
      'Fixes #',
      'Gate impact reviewed:',
      'Deleted code reviewed:',
    ]) {
      expect(tpl).toContain(field)
    }
  })
})

describe('anti-loop DB gate', () => {
  it('SQL gate asserts RLS-on, no permissive write policy, two-user IDOR', () => {
    const sql = read('supabase/tests/040_rls_anti_loop.test.sql')
    expect(sql).toContain('relrowsecurity')
    expect(sql).toContain("cmd <> 'SELECT'")
    expect(sql).toContain('IDOR read')
    expect(sql).toContain('IDOR delete')
    expect(sql).toContain('rollback;')
    // Existing CI sql job must keep running every supabase/tests/*.test.sql
    expect(read('scripts/run-sql-tests.sh')).toContain('supabase/tests/*.test.sql')
    expect(read('.github/workflows/ci.yml')).toContain('sql migrations + RLS tests')
  })
})

describe('anti-loop workflow hardening', () => {
  const wfDir = path.join(root, '.github/workflows')
  const workflows = readdirSync(wfDir).filter((f) => f.endsWith('.yml'))

  it('every action in every workflow is pinned to a full SHA', () => {
    const unpinned = []
    for (const file of workflows) {
      for (const line of read(`.github/workflows/${file}`).split('\n')) {
        const m = line.match(/uses:\s*([^\s#]+)/)
        if (m && !m[1].startsWith('./') && !/@[0-9a-f]{40}$/.test(m[1])) {
          unpinned.push(`${file}: ${m[1]}`)
        }
      }
    }
    expect(unpinned).toEqual([])
  })

  it('no pull_request_target anywhere; permissions declared per workflow', () => {
    for (const file of workflows) {
      const wf = read(`.github/workflows/${file}`)
      expect(wf, file).not.toContain('pull_request_target')
      expect(wf, file).toMatch(/permissions:/)
      expect(wf, file).toMatch(/timeout-minutes:/)
    }
  })

  it('dependabot covers npm + github-actions', () => {
    const dep = read('.github/dependabot.yml')
    expect(dep).toContain('package-ecosystem: "npm"')
    expect(dep).toContain('package-ecosystem: "github-actions"')
  })

  it('required-check job names are stable (ruleset must list these exact names)', () => {
    const ci = read('.github/workflows/ci.yml')
    for (const name of [
      'pr rules (regression test + docs updated)',
      'lint + tests + build + e2e',
      'sql migrations + RLS tests (throwaway Postgres)',
      'edge function deno tests',
      'lighthouse (mobile, Slow 4G)',
    ]) {
      expect(ci).toContain(`name: ${name}`)
    }
  })
})

describe('anti-loop live alerts (threshold logic; external firing UNVERIFIED)', () => {
  it('monitor workflow keeps 15-min heartbeat + failure webhook', () => {
    const mon = read('.github/workflows/monitor.yml')
    expect(mon).toContain("cron: '*/15 * * * *'")
    expect(mon).toContain('if: failure()')
    expect(mon).toContain('smoke-test.mjs')
  })

  it('dead-man: missing/stale heartbeat alerts, fresh does not', () => {
    expect(heartbeatAlert(undefined, 1000).alert).toBe(true)
    expect(heartbeatAlert(0, 31 * 60 * 1000).alert).toBe(true)
    expect(heartbeatAlert(0, 10 * 60 * 1000).alert).toBe(false)
  })

  it('fallback served = degraded alert; unknown count alerts too', () => {
    expect(fallbackAlert(1).alert).toBe(true)
    expect(fallbackAlert(undefined).alert).toBe(true)
    expect(fallbackAlert(0).alert).toBe(false)
  })

  it('play p95 > 1.5s alerts; too few samples is not a pass', () => {
    expect(playP95Alert(Array(20).fill(2000)).alert).toBe(true)
    expect(playP95Alert(Array(20).fill(900)).alert).toBe(false)
    expect(playP95Alert([100, 100]).alert).toBe(true)
  })
})

describe('anti-loop system: 10 main loop issues mapped, none missing', () => {
  it('gate-rules doc carries all 10 loop issues with lock + proof status', () => {
    const doc = read('docs/6docs/08-Gate-Rules.md')
    for (const issue of [
      'Slow play',
      'Redis silent / fallback masking',
      'Stale SW / merged != live',
      'CLS / LCP banner jump',
      'Signed URL expiry 403',
      'False empty state',
      'Weak tests',
      'Doc drift',
      'Silent monitoring / cron',
      'RLS policy / IDOR',
    ]) {
      expect(doc).toContain(issue)
    }
    expect(doc).toContain('UNVERIFIED')
  })
})

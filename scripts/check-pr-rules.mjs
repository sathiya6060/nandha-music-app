#!/usr/bin/env node
// PR rules gate (v1.2.29) — turns the owner's written rules into a CI
// failure, so they cannot be skipped by whoever (or whatever tool) opens
// the PR. Config via env only (no CLI paths): PR_TITLE, PR_BODY, BASE_SHA, HEAD_SHA.
//   R1  A "fix" PR must add or change a test (regression test/gate), so the
//       same bug cannot come back unnoticed.
//   R2  A PR that changes app, edge-function or database code must also
//       change a document in docs/6docs/ (no stale docs).
//   R3  GATE ALERT (21 Dec 2026): a PR that changes gate-critical code
//       (workflows, gate scripts, e2e specs, gate configs — the same
//       paths listed in .github/CODEOWNERS) must carry a checked
//       "Gate impact reviewed: <impact>" line in the PR body. Gate
//       code is what stops old bugs coming back; editing it without
//       stating the impact is how a gate gets silently weakened.
//       CODEOWNERS cannot enforce this for a solo owner (no self-
//       approval), so this rule is the alert that actually fires.
// Exempt: dependency bumps, docs-only and test-only PRs (R2 only applies to
// runtime code). Pure logic is exported for unit tests.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const TEST_DIR_RE = /(?:^|\/)(?:__tests__|e2e|tests)\//
const TEST_FILE_RE = /\.test\.(?:js|jsx|ts|mjs)$/
const RUNTIME_RE = /^(src|functions|supabase\/functions|supabase\/migrations)\//
const DOC_RE = /^docs\/6docs\/[^/]+\.md$/
const GATE_RE = /^(?:\.github\/workflows\/|\.github\/CODEOWNERS$|scripts\/(?:check-[^/]+|[^/]*gate[^/]*)\.mjs$|scripts\/(?:pre-deploy-check\.sh|smoke-test\.mjs|run-sql-tests\.sh|live-playback-check\.mjs)$|e2e\/|lighthouserc(?:\.pagespeed)?\.cjs$|playwright(?:\.[a-z]+)?\.config\.js$|vitest\.config\.js$|\.oxlintrc\.json$)/
const GATE_ACK_RE = /-\s*\[x\]\s*Gate impact reviewed:\s*(\S.*)$/im

export function evaluateRules({ title = '', body = '', files = [] }) {
  const problems = []
  const depsBump = /^chore\(deps/i.test(title) || /^build\(deps/i.test(title)
  const isTest = (f) => TEST_DIR_RE.test(f) || TEST_FILE_RE.test(f)
  const runtime = files.filter((f) => RUNTIME_RE.test(f) && !isTest(f))
  if (!depsBump && /\b(?:fix|fixes|fixed|bug|bugfix|hotfix|regression)\b/i.test(title) && !files.some(isTest)) {
    problems.push('R1: a "fix" PR must add or change a regression test (src/**/__tests__, e2e/, supabase/tests/).')
  }
  if (!depsBump && runtime.length > 0 && !files.some((f) => DOC_RE.test(f))) {
    problems.push(`R2: runtime code changed (${runtime.slice(0, 3).join(', ')}${runtime.length > 3 ? ', ...' : ''}) but no docs/6docs/*.md was updated (version/date/changelog).`)
  }
  const gateFiles = files.filter((f) => GATE_RE.test(f))
  if (gateFiles.length > 0) {
    const ack = String(body).match(GATE_ACK_RE)
    const impact = ack ? ack[1].trim() : ''
    if (impact.length < 10 || /^(?:tbd|todo|n\/a|none|ok|yes)\.?$/i.test(impact)) {
      problems.push(
        `R3 GATE ALERT: this PR changes gate-critical code (${gateFiles.slice(0, 5).join(', ')}${gateFiles.length > 5 ? ', ...' : ''}). ` +
        'Gate code must not be changed casually — weakening it lets old bugs return. ' +
        'Add a checked line to the PR body: "- [x] Gate impact reviewed: <what this change does to the gate and why it does not weaken it>".'
      )
    }
  }
  return problems
}

// PR body source: PR_BODY env when set, else the Actions event payload
// (GITHUB_EVENT_PATH) — so R3 works without editing ci.yml, which the
// GitHub App token cannot write (no workflows permission, 403).
export function prBodyFromEvent(event) {
  return event?.pull_request?.body || ''
}

const SHA_RE = /^[0-9a-f]{40}$/

function changedFiles(base, head) {
  if (!SHA_RE.test(String(base)) || !SHA_RE.test(String(head))) throw new Error('BASE_SHA/HEAD_SHA must be 40-hex commit ids')
  const out = execFileSync('/usr/bin/git', ['diff', '--name-only', `${base}...${head}`], { encoding: 'utf8', env: { ...process.env, PATH: '/usr/bin:/bin' } })
  return out.split('\n').map((s) => s.trim()).filter(Boolean)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { PR_TITLE, PR_BODY, BASE_SHA, HEAD_SHA } = process.env
  if (!BASE_SHA || !HEAD_SHA) {
    console.error('PR rules gate: BASE_SHA and HEAD_SHA are required (UNVERIFIED is a failure, not a pass).')
    process.exit(2)
  }
  let body = PR_BODY || ''
  if (!body && process.env.GITHUB_EVENT_PATH) {
    try { body = prBodyFromEvent(JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))) } catch { body = '' }
  }
  const problems = evaluateRules({ title: PR_TITLE || '', body, files: changedFiles(BASE_SHA, HEAD_SHA) })
  if (problems.length) {
    for (const p of problems) console.error(`FAIL ${p}`)
    process.exit(1)
  }
  console.log('PR rules gate: PASS (R1 regression test, R2 docs updated, R3 gate-impact alert)')
}

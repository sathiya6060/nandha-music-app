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
//   R4  DELETED CODE ALERT (22 Dec 2026): a PR whose diff deletes old
//       code — a whole code/test file removed, >=20 net lines removed
//       from one code file, or >=50 net code lines removed in total —
//       must carry a checked "Deleted code reviewed: <what was removed
//       and why the old behaviour is not needed / what replaces it>"
//       line. Old working code disappearing silently in a diff is how
//       fixed behaviour regresses (the rework loop); this makes the
//       deletion named and reviewed BEFORE merge, in the PR itself.
//       Small edits and line-for-line replacements do not trigger it;
//       docs and lockfiles are exempt (churn, not behaviour).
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
const DELETED_ACK_RE = /-\s*\[x\]\s*Deleted code reviewed:\s*(\S.*)$/im
// Code whose deletion can remove behaviour. Docs (*.md) and lockfiles
// churn without changing behaviour, so they never trigger R4.
const CODE_RE = /^(?:src|scripts|e2e|functions|supabase|public)\/|\.(?:js|jsx|ts|tsx|mjs|cjs|css|html|sql|sh|yml|yaml|json)$/
const DELETION_EXEMPT_RE = /(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$|\.md$/i
export const DELETED_FILE_NET = 20
export const DELETED_TOTAL_NET = 50

// diffStats: [{ file, added, deleted, status }] from `git diff --numstat`
// + `--name-status`. Returns the R4-triggering entries (may be empty).
export function deletedCodeAlerts(diffStats = []) {
  const alerts = []
  let totalNet = 0
  for (const s of diffStats) {
    const file = String(s?.file || '')
    if (!file || DELETION_EXEMPT_RE.test(file) || !CODE_RE.test(file)) continue
    const added = Number(s.added) || 0
    const deleted = Number(s.deleted) || 0
    const net = deleted - added
    if (net > 0) totalNet += net
    if (s.status === 'D') alerts.push({ file, added, deleted, reason: 'file deleted' })
    else if (net >= DELETED_FILE_NET) alerts.push({ file, added, deleted, reason: `-${deleted}/+${added}` })
  }
  if (alerts.length === 0 && totalNet >= DELETED_TOTAL_NET) {
    alerts.push({ file: '(all code files)', added: 0, deleted: totalNet, reason: `${totalNet} net lines deleted` })
  }
  return alerts
}

export function evaluateRules({ title = '', body = '', files = [], diffStats = [] }) {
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
  const deletions = deletedCodeAlerts(diffStats)
  if (deletions.length > 0) {
    const ack = String(body).match(DELETED_ACK_RE)
    const note = ack ? ack[1].trim() : ''
    if (note.length < 10 || /^(?:tbd|todo|n\/a|none|ok|yes)\.?$/i.test(note)) {
      const list = deletions.slice(0, 5).map((d) => `${d.file} (${d.reason})`).join(', ')
      problems.push(
        `R4 DELETED CODE ALERT: this PR deletes old code (${list}${deletions.length > 5 ? ', ...' : ''}). ` +
        'Deleted old code is how working behaviour silently regresses. Before merge, name it in the PR body: ' +
        '"- [x] Deleted code reviewed: <what was removed and why the old behaviour is not needed, or what replaces it>".'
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

function gitDiff(args) {
  return execFileSync('/usr/bin/git', args, { encoding: 'utf8', env: { ...process.env, PATH: '/usr/bin:/bin' } })
}

function changedFiles(base, head) {
  if (!SHA_RE.test(String(base)) || !SHA_RE.test(String(head))) throw new Error('BASE_SHA/HEAD_SHA must be 40-hex commit ids')
  const out = gitDiff(['diff', '--name-only', `${base}...${head}`])
  return out.split('\n').map((s) => s.trim()).filter(Boolean)
}

// Per-file added/deleted line counts + status (D = file deleted), so R4
// sees exactly what old code this PR removes. Binary files report '-'
// in numstat; count them as 0 lines (status D still alerts).
export function parseDiffStats(numstat, nameStatus) {
  const status = new Map()
  for (const line of String(nameStatus).split('\n')) {
    const [code, ...rest] = line.split('\t')
    const file = rest[rest.length - 1]?.trim()
    if (code && file) status.set(file, code.trim()[0])
  }
  const stats = []
  for (const line of String(numstat).split('\n')) {
    const [added, deleted, ...rest] = line.split('\t')
    const file = rest[rest.length - 1]?.trim()
    if (!file) continue
    stats.push({
      file,
      added: added === '-' ? 0 : Number(added) || 0,
      deleted: deleted === '-' ? 0 : Number(deleted) || 0,
      status: status.get(file) || 'M',
    })
  }
  return stats
}

function diffStats(base, head) {
  return parseDiffStats(
    gitDiff(['diff', '--numstat', `${base}...${head}`]),
    gitDiff(['diff', '--name-status', `${base}...${head}`])
  )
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
  const stats = diffStats(BASE_SHA, HEAD_SHA)
  const problems = evaluateRules({ title: PR_TITLE || '', body, files: changedFiles(BASE_SHA, HEAD_SHA), diffStats: stats })
  const deletions = deletedCodeAlerts(stats)
  if (deletions.length > 0 && !problems.some((p) => p.startsWith('R4'))) {
    console.log(`R4 DELETED CODE ALERT (acknowledged): ${deletions.map((d) => `${d.file} (${d.reason})`).join(', ')}`)
  }
  if (problems.length) {
    for (const p of problems) console.error(`FAIL ${p}`)
    process.exit(1)
  }
  console.log('PR rules gate: PASS (R1 regression test, R2 docs updated, R3 gate-impact alert, R4 deleted-code alert)')
}

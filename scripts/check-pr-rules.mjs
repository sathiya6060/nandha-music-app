#!/usr/bin/env node
// PR rules gate (v1.2.29) — turns the owner's written rules into a CI
// failure, so they cannot be skipped by whoever (or whatever tool) opens
// the PR. Config via env only (no CLI paths): PR_TITLE, BASE_SHA, HEAD_SHA.
//   R1  A "fix" PR must add or change a test (regression test/gate), so the
//       same bug cannot come back unnoticed.
//   R2  A PR that changes app, edge-function or database code must also
//       change a document in docs/6docs/ (no stale docs).
// Exempt: dependency bumps, docs-only and test-only PRs (R2 only applies to
// runtime code). Pure logic is exported for unit tests.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const TEST_DIR_RE = /(?:^|\/)(?:__tests__|e2e|tests)\//
const TEST_FILE_RE = /\.test\.(?:js|jsx|ts|mjs)$/
const RUNTIME_RE = /^(src|functions|supabase\/functions|supabase\/migrations)\//
const DOC_RE = /^docs\/6docs\/[^/]+\.md$/

export function evaluateRules({ title = '', files = [] }) {
  const problems = []
  if (/^chore\(deps/i.test(title) || /^build\(deps/i.test(title)) return problems
  const isTest = (f) => TEST_DIR_RE.test(f) || TEST_FILE_RE.test(f)
  const runtime = files.filter((f) => RUNTIME_RE.test(f) && !isTest(f))
  if (/\b(?:fix|fixes|fixed|bug|bugfix|hotfix|regression)\b/i.test(title) && !files.some(isTest)) {
    problems.push('R1: a "fix" PR must add or change a regression test (src/**/__tests__, e2e/, supabase/tests/).')
  }
  if (runtime.length > 0 && !files.some((f) => DOC_RE.test(f))) {
    problems.push(`R2: runtime code changed (${runtime.slice(0, 3).join(', ')}${runtime.length > 3 ? ', ...' : ''}) but no docs/6docs/*.md was updated (version/date/changelog).`)
  }
  return problems
}

const SHA_RE = /^[0-9a-f]{40}$/

function changedFiles(base, head) {
  if (!SHA_RE.test(String(base)) || !SHA_RE.test(String(head))) throw new Error('BASE_SHA/HEAD_SHA must be 40-hex commit ids')
  const out = execFileSync('/usr/bin/git', ['diff', '--name-only', `${base}...${head}`], { encoding: 'utf8', env: { ...process.env, PATH: '/usr/bin:/bin' } })
  return out.split('\n').map((s) => s.trim()).filter(Boolean)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { PR_TITLE, BASE_SHA, HEAD_SHA } = process.env
  if (!BASE_SHA || !HEAD_SHA) {
    console.error('PR rules gate: BASE_SHA and HEAD_SHA are required (UNVERIFIED is a failure, not a pass).')
    process.exit(2)
  }
  const problems = evaluateRules({ title: PR_TITLE || '', files: changedFiles(BASE_SHA, HEAD_SHA) })
  if (problems.length) {
    for (const p of problems) console.error(`FAIL ${p}`)
    process.exit(1)
  }
  console.log('PR rules gate: PASS (R1 regression test, R2 docs updated)')
}

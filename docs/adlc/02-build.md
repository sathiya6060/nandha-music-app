# ADLC Build

## Purpose
Implement the Spec with the smallest safe change; permanent fix,
never a workaround that hides the root cause.

## Rules
- Branch per change; PR template filled with real text, no skipped
  checklist items (write n/a with reason where truly not applicable).
- Follow `AGENTS.md`: read the 6 documents first, update affected
  docs/changelog in the same PR, no silent behaviour change.
- No secrets in code, logs, or PR text; signed URLs and tokens are
  never printed. Log safe state only (kind/status/codes).
- Prefer existing patterns (player engine, gate tests, workflows)
  over new abstractions; delete dead code only when reviewed.
- Every fix ships its regression test in the same PR (see Test).

## Exit criteria
Diff matches Spec scope, builds locally/CI, and the PR explains
root cause, change, and rollback in plain language.

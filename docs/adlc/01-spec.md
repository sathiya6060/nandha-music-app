# ADLC Spec

## Purpose
Turn Intent into a testable contract before Build.

## Template
- Behaviour: exact user-visible behaviour and edge cases.
- Acceptance criteria: numbered, each verifiable by a named test or
  live check (e.g. currentTime > 6.5s, srcKind = signed, mint 200).
- Contracts: API/schema/auth boundaries touched; link `docs/spec.md`,
  `docs/openapi.yaml`, `docs/6docs/` schema doc. No silent contract drift.
- Non-functional: perf budget, security (signed URLs never logged),
  accessibility, offline behaviour.
- Rollback: how the change is reverted if Gate/Monitor goes red.

## Rules
- Every acceptance criterion maps to a Test-stage check; untestable
  criteria are rewritten or dropped.
- Spec changes update the 6 documents in the same PR when affected.

## Exit criteria
A builder can implement and a tester can verify without inventing
behaviour; open questions are listed, not assumed.

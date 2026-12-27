# ADLC Test

## Purpose
Prove Spec acceptance criteria; a fix without a regression test
that fails on old code is not done.

## Layers in this repo
- Unit/contract: Vitest (`src/**/__tests__/*.test.js`), including
  gate tests that lock config/spec invariants (e.g. syntheticGate).
- E2E: Playwright (`e2e/`, `playwright.config.js`).
- Synthetic: signed-in playback + guest gate
  (`playwright.synthetic.config.js`, `e2e/signed-playback.spec.js`),
  scheduled against production, retries = 0 so flakes stay visible.
- Smoke/live: built-asset and shell checks in CI workflows.

## Rules
- Forced-failure proof: break the guarded thing, gate goes red,
  restore, gate goes green; record it in the PR.
- Never weaken an assertion to make a run pass; fix the cause or
  the harness, keep the user-visible bar (e.g. > 6.5s playback).
- Log safe diagnostics on failure so the next root cause is in the
  log, not guessed.

## Exit criteria
Named tests cover every acceptance criterion and pass in CI on
the PR head commit.

# ADLC Intent

## Purpose
State why a change exists before any code: user problem, evidence
(failed run, issue, monitor signal), and desired outcome.

## Template (copy into the PR / issue)
- Problem: what is broken or missing, with evidence link (run/issue/log).
- User: who feels it (guest, signed-in listener, admin).
- Outcome: observable result, e.g. signed playback passes the 5s guest
  gate in the synthetic run.
- Out of scope: explicit non-goals; no scope creep during Build.
- Risk if ignored: silent failure, repeat incident, data/security risk.

## Rules
- No intent, no build: a fix without a stated root cause is a guess.
- Evidence over opinion: link the failing run or monitor signal.
- Source of truth: `docs/6docs/` PRD + `AGENTS.md` permanent-fix rule.

## Exit criteria
Intent is written in the PR description and the Spec stage can be
derived from it without asking what success looks like.

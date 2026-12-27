# ADLC Monitor

## Purpose
Watch production after Gate; monitor evidence starts the next
Intent. Silent failure is a bug, not a pass.

## Signals in this repo
- Synthetic (signed-in playback) workflow: scheduled guest-gate +
  signed full-song playback against production; safe state logged
  as `[signed-playback] stall-retry` / `final-state`.
- CI on main + deploy/smoke workflows after merge.
- App/API health per `docs/monitoring.md` inventory (read + write
  paths), PostHog api_error capture, component heartbeats.

## Rules
- A red synthetic/monitor run opens an Intent with the run link and
  logged root-cause fields; do not just re-run until green.
- Repeated flake = defect in product or harness; fix permanently
  and lock it with a gate test (see Test/Gate).
- Never log secrets, signed URLs, or personal data in monitor output.

## Exit criteria
Signals are green on the deployed commit, or a tracked Intent
with owner and evidence exists for every red signal.

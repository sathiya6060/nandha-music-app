# ADLC — AI Development Life Cycle

Nandha Music delivery loop. One stage file per step; each links the
repo source of truth instead of duplicating it.

| Stage | File | Question it answers |
|---|---|---|
| Intent | [00-intent.md](00-intent.md) | Why, for whom, what is out of scope? |
| Spec | [01-spec.md](01-spec.md) | What exactly, acceptance criteria? |
| Build | [02-build.md](02-build.md) | How is it implemented safely? |
| Test | [03-test.md](03-test.md) | How is correctness proven? |
| Gate | [04-gate.md](04-gate.md) | What must be green before merge/deploy? |
| Monitor | [05-monitor.md](05-monitor.md) | How is production watched after deploy? |

Loop: Intent -> Spec -> Build -> Test -> Gate -> Monitor -> new Intent
(from monitor evidence, e.g. a failed synthetic run). A stage is done
only with linked evidence (PR, CI run, log line), never by assertion.

Existing sources of truth stay authoritative: `AGENTS.md`,
`docs/6docs/` (PRD, flow, design, schema, changelog), `docs/spec.md`,
`docs/monitoring.md`, `docs/permanent-gate.md`. ADLC files point to
them; if they disagree, the source of truth wins and ADLC is fixed.

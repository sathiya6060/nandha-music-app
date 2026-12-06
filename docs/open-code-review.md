# OpenCodeReview senior-developer gate

Ordered 6 Dec 2026: SonarQube checks code quality rules; OpenCodeReview
(OCR) adds senior-developer logic review on every same-repository PR to
`main`. It complements CI, Playwright, Lighthouse, and Sonar; it does
not replace them.

## Current blocker: free provider key required

OCR native review needs an LLM provider. GitHub Models was retired on
30 Jul 2026, so `GITHUB_TOKEN` cannot power this workflow. No paid
provider is approved for this repo.

The workflow is installed and fails closed with a clear summary until
the owner adds a free provider key. It must never be reported as a
completed review while that configuration is missing.

Recommended free choice: Google AI Studio / Gemini free tier, because
its OpenAI-compatible endpoint can handle larger review prompts than
small free tiers with low tokens-per-minute. Free-tier prompts may be
used by Google to improve its products, so only use it while this repo
and reviewed diffs are public/non-sensitive. Groq and OpenRouter free
tiers are alternatives, but their request/token limits may make OCR
fail on larger PRs.

## Owner setup (once, values never in chat or repo)

GitHub repo → Settings → Secrets and variables → Actions.

Secrets:

- `OCR_LLM_URL` — provider chat-completions endpoint, HTTPS only.
  Gemini example:
  `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`
- `OCR_LLM_AUTH_TOKEN` — free provider API key.

Variables:

- `OCR_LLM_MODEL` — exact free model ID shown by the provider.
- `OCR_LLM_USE_ANTHROPIC` — `false` for Gemini/Groq/OpenRouter
  OpenAI-compatible endpoints.

Then open or update a same-repository PR. The `OCR senior-developer
review` check must run and post its sticky summary/inline comments.
Verify that run before claiming auto review is active.

## Security controls

- `pull_request` only; never `pull_request_target`.
- Same-repository, non-draft PRs only; fork and Dependabot PRs do not
  receive the provider secret.
- Least permissions: `contents: read`, `pull-requests: write`.
- Official Alibaba action pinned to a full commit SHA; OCR CLI pinned
  to `1.14.9`.
- Medium effort, 150,000-token budget, 20-minute timeout, no raw
  artifacts.
- Project rules in `.opencodereview/rule.json` require stale-cache,
  auth, playback, RLS/GRANT, false-success, and workflow-security
  journey checks.
- Missing configuration fails the check instead of silently passing.

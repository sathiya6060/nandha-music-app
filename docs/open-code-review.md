# OpenCodeReview senior-developer gate

Ordered 6 Dec 2026: SonarQube checks code quality rules; OpenCodeReview
(OCR) adds senior-developer logic review on every same-repository PR to
`main`. It complements CI, Playwright, Lighthouse, and Sonar; it does
not replace them.

## Provider: Gemini free tier with model fallback

OCR native review needs an LLM provider. GitHub Models was retired on
30 Jul 2026, so `GITHUB_TOKEN` cannot power this workflow. No paid
provider is approved for this repo.

The workflow tries free Gemini models sequentially and stops at the
first success:

1. `gemini-3.5-flash-lite`
2. `gemini-3.1-flash-lite` (only if the first attempt fails)
3. `gemini-3.8-flash` (only if the second attempt fails)

If all three fail, the job fails. This protects against a single
model's free-tier quota being exhausted (for example HTTP 429
`RESOURCE_EXHAUSTED`). No model-specific `llm_reasoning_effort` is set,
because unsupported thinking levels return HTTP 400 for some models.
OCR effort is `low`, with sticky summary and incremental review on.

Free-tier data may be used by Google to improve its products, so only
use it while this repo and reviewed diffs are public/non-sensitive.

## Owner setup (once, values never in chat or repo)

GitHub repo -> Settings -> Secrets and variables -> Actions.

Secrets:

- `OCR_LLM_URL` - provider chat-completions endpoint, HTTPS only.
  Gemini example:
  `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`
- `OCR_LLM_AUTH_TOKEN` - free provider API key.

Variables:

- `OCR_LLM_USE_ANTHROPIC` - `false` for Gemini/Groq/OpenRouter
  OpenAI-compatible endpoints.

Then open or update a same-repository PR. The `OCR senior-developer
review` check must run and post its sticky summary/inline comments.
Verify that run before claiming auto review is active.

## Security controls

- `pull_request` only; never `pull_request_target`.
- Same-repository, non-draft PRs only; Dependabot PRs are skipped, so
  fork code never receives the provider key.
- Least permissions: `contents: read`, `pull-requests: write`.
- Alibaba action pinned by full commit SHA; OCR CLI pinned.
- Low effort, 150,000-token budget, no review artifacts uploaded, and
  no raw secrets in comments/logs. OCR may still send reviewed diffs
  to the configured free provider.
- Fails closed with a clear summary if provider configuration is
  missing; it must never be reported as a completed review then.

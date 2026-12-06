// Permanent gate (6 Dec 2026): OCR senior-developer auto review must
// stay safe and fail closed. Sonar rules missed stale-cache logic;
// removing/weakening this workflow reopens that review gap.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const workflow = readFileSync(path.join(root, '.github/workflows/open-code-review.yml'), 'utf8')
const rules = JSON.parse(readFileSync(path.join(root, '.opencodereview/rule.json'), 'utf8'))

describe('OpenCodeReview senior-developer gate', () => {
  it('uses pull_request only and never exposes secrets to forks', () => {
    expect(workflow).toContain('pull_request:')
    expect(workflow).not.toContain('pull_request_target')
    expect(workflow).toContain('head.repo.full_name == github.repository')
    expect(workflow).toContain("github.actor != 'dependabot[bot]'")
  })

  it('keeps least permissions, pinned action/CLI, and token cap', () => {
    expect(workflow).toContain('contents: read')
    expect(workflow).toContain('pull-requests: write')
    expect(workflow).toMatch(/alibaba\/open-code-review@[0-9a-f]{40}/)
    expect(workflow).toContain("ocr_version: '1.14.9'")
    expect(workflow).toContain("max_tokens_budget: '150000'")
    expect(workflow).toContain("upload_artifacts: 'false'")
  })

  it('fails closed when free provider configuration is missing', () => {
    expect(workflow).toContain('OpenCodeReview not configured')
    expect(workflow).toContain('does not fake a review')
    expect(workflow).toContain('exit 1')
  })

  it('keeps senior journey rules for stale cache, auth, RLS and workflows', () => {
    const text = JSON.stringify(rules).toLowerCase()
    for (const phrase of ['stale service-worker/cache', 'guest vs signed-in', 'rls plus table grant', 'pull_request_target', 'pinned audio']) {
      expect(text).toContain(phrase)
    }
  })
})

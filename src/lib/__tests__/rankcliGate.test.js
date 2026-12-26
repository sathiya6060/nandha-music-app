import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('RankCLI SEO workflow', () => {
  it('audits production, gates on SEO score>=80, action pinned by SHA', () => {
    const workflow = read('.github/workflows/rankcli-seo.yml')
    expect(workflow).toContain('name: RankCLI SEO')
    expect(workflow).toContain('integrallis/rankcli-action@d771074cd7ff032a529a03d9611d6a86534509ae')
    expect(workflow).toContain('https://nandhamusic.pages.dev')
    expect(workflow).toContain('fail-on: score<80')
    expect(workflow).toContain('contents: read')
    expect(workflow).toContain('timeout-minutes: 10')
  })
})

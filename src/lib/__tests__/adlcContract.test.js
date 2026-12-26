import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('ADLC stage files', () => {
  it('has intent spec build test gate monitor stages linked from index', () => {
    const index = read('docs/adlc/README.md')
    const stages = [
      ['docs/adlc/00-intent.md', '# ADLC Intent'],
      ['docs/adlc/01-spec.md', '# ADLC Spec'],
      ['docs/adlc/02-build.md', '# ADLC Build'],
      ['docs/adlc/03-test.md', '# ADLC Test'],
      ['docs/adlc/04-gate.md', '# ADLC Gate'],
      ['docs/adlc/05-monitor.md', '# ADLC Monitor'],
    ]
    for (const [path, heading] of stages) {
      expect(read(path)).toContain(heading)
      expect(index).toContain(path.split('/').pop())
    }
  })
})

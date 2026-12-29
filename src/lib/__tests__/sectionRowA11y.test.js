import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// Deploy #63-65 PageSpeed gate: accessibility 0.97. Axe probe found
// scrollable-region-focusable on .section-row (horizontal scroll region
// without keyboard access). Every .section-row must be focusable + labelled.
describe('section-row keyboard access (PageSpeed a11y gate)', () => {
  it('Section row is focusable region with label', () => {
    const s = readFileSync('src/components/Section.jsx', 'utf8')
    expect(s).toContain('className="section-row" tabIndex={0} role="region"')
  })
  it('Home daily-mix row is focusable region with label', () => {
    const s = readFileSync('src/pages/Home.jsx', 'utf8')
    expect(s).toContain('className="section-row" tabIndex={0} role="region"')
  })
  it('no bare section-row remains in src', () => {
    for (const f of ['src/components/Section.jsx', 'src/pages/Home.jsx']) {
      const s = readFileSync(f, 'utf8')
      expect(s).not.toContain('<div className="section-row">')
    }
  })
})

// WCAG 2.5.8 regression (13 Dec 2026 UI sweep): standalone links must
// carry .tap-link, which guarantees a >=44px target (v1.2.44: raised
// from the WCAG 2.5.8 24px floor after the 17 Dec UI/UX audit).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')

describe('tap targets', () => {
  it('defines .tap-link with a 44px minimum', () => {
    expect(read('styles/theme.css')).toMatch(/\.tap-link\s*\{[^}]*min-height:\s*44px/)
  })
  it('Track meta links use the layout-neutral .tap-area hit area', () => {
    expect(read('styles/theme.css')).toMatch(/\.tap-area::after\s*\{[^}]*inset:/)
    expect((read('pages/Track.jsx').match(/className="tap-area"/g) || []).length).toBe(2)
  })
  it.each(['pages/Login.jsx', 'pages/ForgotPassword.jsx'])('%s uses tap-link', (f) => {
    expect(read(f)).toContain('className="tap-link"')
  })
})

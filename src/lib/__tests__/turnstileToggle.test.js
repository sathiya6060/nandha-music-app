// Turnstile admin toggle regression (v1.2.38, 17 Dec 2026).
// Default ON, OFF hides widget app-side only; sanitize keeps boolean.
import { describe, it, expect } from 'vitest'
import { effectiveTurnstileSiteKey, turnstileRequired } from '../turnstile.js'
import { sanitizeSiteSettings } from '../adminStore.js'

describe('turnstile admin toggle', () => {
  it('ON / unset keeps the site key (login never breaks by default)', () => {
    expect(effectiveTurnstileSiteKey('key', 1)).toBe('key')
    expect(effectiveTurnstileSiteKey('key', undefined)).toBe('key')
    expect(turnstileRequired(effectiveTurnstileSiteKey('key', undefined), null)).toBe(true)
  })
  it('OFF hides the widget: no key, never blocked, no token needed', () => {
    expect(effectiveTurnstileSiteKey('key', 0)).toBe('')
    expect(turnstileRequired(effectiveTurnstileSiteKey('key', 0), null)).toBe(false)
  })
  it('sanitize keeps 1/0 toggle, drops wrong types', () => {
    expect(sanitizeSiteSettings({ turnstileEnabled: 0 }).turnstileEnabled).toBe(0)
    expect(sanitizeSiteSettings({ turnstileEnabled: 1 }).turnstileEnabled).toBe(1)
    expect(sanitizeSiteSettings({ turnstileEnabled: 'off' }).turnstileEnabled).toBeUndefined()
  })
})

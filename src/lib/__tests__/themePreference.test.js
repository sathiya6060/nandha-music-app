import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  THEME_STORAGE_KEY,
  applyThemePreference,
  getThemePreference,
  resolveTheme,
  setThemePreference,
} from '../themePreference.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('theme preference', () => {
  it('defaults to the system preference and resolves system dark by default', () => {
    vi.stubGlobal('localStorage', { getItem: () => null })
    expect(getThemePreference()).toBe('system')
    expect(resolveTheme('system')).toBe('dark')
    expect(resolveTheme('system', true)).toBe('light')
  })

  it('loads a saved preference and applies its resolved theme to the document root', () => {
    const store = new Map([[THEME_STORAGE_KEY, 'light']])
    vi.stubGlobal('localStorage', { getItem: (key) => store.get(key) ?? null })
    const root = { dataset: {}, style: {} }
    vi.stubGlobal('document', { documentElement: root })
    vi.stubGlobal('matchMedia', () => ({ matches: false }))

    expect(getThemePreference()).toBe('light')
    expect(applyThemePreference()).toBe('light')
    expect(root.dataset.theme).toBe('light')
    expect(root.style.colorScheme).toBe('light')
  })

  it('persists valid selections and rejects unknown values', () => {
    const store = new Map()
    vi.stubGlobal('localStorage', {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, String(value)),
    })
    const root = { dataset: {}, style: {} }
    vi.stubGlobal('document', { documentElement: root })
    vi.stubGlobal('matchMedia', () => ({ matches: true }))

    expect(setThemePreference('dark')).toBe(true)
    expect(store.get(THEME_STORAGE_KEY)).toBe('dark')
    expect(root.dataset.theme).toBe('dark')
    expect(setThemePreference('sepia')).toBe(false)
    expect(store.get(THEME_STORAGE_KEY)).toBe('dark')
  })
})

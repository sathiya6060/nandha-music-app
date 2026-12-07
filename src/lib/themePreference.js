export const THEME_STORAGE_KEY = 'nandha-theme-preference'
export const THEME_CHANGE_EVENT = 'nandha-theme-preference-changed'

const VALID_PREFERENCES = new Set(['system', 'light', 'dark'])

export function getThemePreference() {
  try {
    const value = globalThis.localStorage?.getItem(THEME_STORAGE_KEY)
    return VALID_PREFERENCES.has(value) ? value : 'system'
  } catch {
    return 'system'
  }
}

export function resolveTheme(preference, prefersLight = false) {
  if (preference === 'light' || preference === 'dark') return preference
  return prefersLight ? 'light' : 'dark'
}

export function applyThemePreference(preference = getThemePreference()) {
  const root = globalThis.document?.documentElement
  if (!root) return resolveTheme(preference)

  let prefersLight = false
  try {
    prefersLight = Boolean(globalThis.matchMedia?.('(prefers-color-scheme: light)').matches)
  } catch {
    prefersLight = false
  }

  const theme = resolveTheme(preference, prefersLight)
  root.dataset.theme = theme
  if (root.style) root.style.colorScheme = theme
  return theme
}

export function setThemePreference(preference) {
  if (!VALID_PREFERENCES.has(preference)) return false
  try {
    globalThis.localStorage?.setItem(THEME_STORAGE_KEY, preference)
  } catch {
    // Keep the current session usable even when storage is unavailable.
  }
  applyThemePreference(preference)
  if (typeof globalThis.dispatchEvent === 'function' && typeof globalThis.CustomEvent === 'function') {
    globalThis.dispatchEvent(new globalThis.CustomEvent(THEME_CHANGE_EVENT, { detail: { preference } }))
  }
  return true
}

export function initializeThemePreference() {
  applyThemePreference()
  if (typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener('storage', (event) => {
      if (event.key === THEME_STORAGE_KEY) applyThemePreference()
    })
  }
  const media = globalThis.matchMedia?.('(prefers-color-scheme: light)')
  if (media?.addEventListener) {
    media.addEventListener('change', () => {
      if (getThemePreference() === 'system') applyThemePreference('system')
    })
  } else if (media?.addListener) {
    media.addListener(() => {
      if (getThemePreference() === 'system') applyThemePreference('system')
    })
  }
}

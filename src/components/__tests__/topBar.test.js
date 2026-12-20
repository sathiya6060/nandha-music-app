// TopBar auth flash (28 Nov 2026 live-verify).
//
// On a fresh load after sign-in, the header briefly showed "Sign in
// / Sign up" before the account button appeared — TopBar rendered
// the signed-out buttons whenever `user == null`, including while
// AuthProvider was still settling the session (loading === true).
// The fix: while auth is loading the header shows a neutral
// placeholder (same 40px footprint as the avatar, no links) and
// never the signed-out buttons. These tests render the REAL
// AuthProvider + the REAL TopBar in jsdom with a controllable
// getSession, and fail on the old code (the old TopBar shows the
// Sign in / Sign up links while loading is still true).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { installDom } from '../../lib/__tests__/testHelpers.js'

vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co')
vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test-anon-key')

// Controllable session: getSession returns the pending promise until
// a test resolves it with a user (or with null for a guest).
const authState = vi.hoisted(() => ({
  sessionPromise: null,
  user: null,
}))

vi.mock('../../lib/supabase.js', () => ({
  supabase: {
    auth: {
      getSession: () => authState.sessionPromise,
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      signOut: async () => ({}),
    },
    rpc: async (name) => ({ data: name === 'is_admin', error: null }),
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
      }),
    }),
  },
}))

vi.mock('../../lib/i18n.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    useI18n: () => ({ lang: 'en', setLang: () => {}, t: (k) => k, tp: (k) => k, locales: ['en'] }),
  }
})

const ADMIN_USER = { id: 'u-admin', email: 'officialnandhamusic@gmail.com' }

function deferredSession() {
  let release
  const promise = new Promise((res) => {
    release = res
  })
  return { promise, release }
}

async function renderTopBar() {
  installDom('https://nandhamusic.pages.dev/')
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter } = await import('react-router-dom')
  const { AuthProvider } = await import('../../lib/AuthProvider.jsx')
  const { default: TopBar } = await import('../../components/TopBar.jsx')

  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(h(MemoryRouter, null, h(AuthProvider, null, h(TopBar))))
  })
  return {
    act,
    container,
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    },
  }
}

beforeEach(() => {
  authState.sessionPromise = new Promise(() => {})
  authState.user = null
})

describe('TopBar while auth is settling', () => {
  it('never shows Sign in / Sign up while the session is still loading', async () => {
    const session = deferredSession()
    authState.sessionPromise = session.promise
    const rendered = await renderTopBar()
    try {
      await rendered.act(async () => {
        await new Promise((r) => setTimeout(r, 50))
      })
      // The session has not settled yet: no signed-out buttons, and
      // a neutral placeholder holds the avatar's place (no layout
      // shift when the account button appears).
      expect(rendered.container.querySelector('.topbar__auth-loading')).not.toBeNull()
      expect(rendered.container.querySelector('.topbar__auth-loading a, .topbar__auth-loading button')).toBeNull()
      expect(rendered.container.querySelector('.topbar__avatar')).toBeNull()

      // The session lands (signed-in admin): the account button
      // appears, still no Sign in / Sign up.
      await rendered.act(async () => {
        session.release({ data: { session: { user: ADMIN_USER } } })
        await new Promise((r) => setTimeout(r, 100))
      })
      expect(rendered.container.querySelector('.topbar__avatar')).not.toBeNull()
      expect(rendered.container.textContent).not.toContain('nav.signIn')
      expect(rendered.container.textContent).not.toContain('nav.signUp')
    } finally {
      await rendered.cleanup()
    }
  })

  it('shows Sign in / Sign up only after the session settles as a guest', async () => {
    const session = deferredSession()
    authState.sessionPromise = session.promise
    const rendered = await renderTopBar()
    try {
      await rendered.act(async () => {
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.container.querySelector('.topbar__auth-loading a, .topbar__auth-loading button')).toBeNull()
      await rendered.act(async () => {
        session.release({ data: { session: null } })
        await new Promise((r) => setTimeout(r, 100))
      })
      expect(rendered.container.textContent).toContain('nav.signIn')
      expect(rendered.container.textContent).toContain('nav.signUp')
      expect(rendered.container.querySelector('.topbar__auth-loading')).toBeNull()
    } finally {
      await rendered.cleanup()
    }
  })
})

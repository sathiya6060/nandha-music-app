// P1 batch 1 (5 Dec 2026 audit): auth recovery wiring.
// Forgot/reset/resend pages and the session-expiry banner called
// AuthProvider methods/fields that did not exist, so every recovery
// submit threw instead of reaching Supabase Auth.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { installDom } from './testHelpers.js'

const mock = vi.hoisted(() => ({
  sessionUser: null,
  listener: null,
  calls: [],
  throwNext: false,
  rpcImpl: null,
  signOutError: null,
}))

vi.mock('../supabase.js', () => ({
  supabase: {
    rpc: (...args) =>
      mock.rpcImpl ? mock.rpcImpl(...args) : Promise.resolve({ data: false, error: null }),
    auth: {
      getSession: async () => ({
        data: { session: mock.sessionUser ? { user: mock.sessionUser } : null },
      }),
      onAuthStateChange: (cb) => {
        mock.listener = cb
        return { data: { subscription: { unsubscribe: () => {} } } }
      },
      resetPasswordForEmail: async (...args) => {
        mock.calls.push(['reset', ...args])
        if (mock.throwNext) throw new Error('network down')
        return { data: {}, error: null }
      },
      updateUser: async (...args) => {
        mock.calls.push(['update', ...args])
        if (mock.throwNext) throw new Error('network down')
        return { data: { user: mock.sessionUser }, error: null }
      },
      resend: async (...args) => {
        mock.calls.push(['resend', ...args])
        if (mock.throwNext) throw new Error('network down')
        return { data: {}, error: null }
      },
      signOut: async () => {
        if (mock.signOutError) return { error: mock.signOutError }
        mock.listener?.('SIGNED_OUT', null)
        return { error: null }
      },
    },
  },
}))

vi.mock('../auth.jsx', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    isSupabaseConfigured: () => true,
    checkAdminRpc: async () => false,
    checkArtistRpc: async () => false,
  }
})

async function renderAuth() {
  installDom('https://nandhamusic.pages.dev/login')
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { AuthProvider } = await import('../AuthProvider.jsx')
  const { useAuth } = await import('../auth.jsx')
  let latest = null
  function Probe() {
    latest = useAuth()
    return null
  }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(h(AuthProvider, null, h(Probe)))
    await new Promise((r) => setTimeout(r, 20))
  })
  return {
    act,
    get auth() {
      return latest
    },
    cleanup: async () => {
      await act(async () => root.unmount())
      container.remove()
    },
  }
}

beforeEach(() => {
  mock.sessionUser = null
  mock.listener = null
  mock.calls = []
  mock.throwNext = false
  mock.rpcImpl = null
  mock.signOutError = null
})

describe('AuthProvider recovery wiring (P1-1)', () => {
  it('exposes reset/update/resend methods wired to Supabase Auth with captcha', async () => {
    const rendered = await renderAuth()
    try {
      expect(typeof rendered.auth.requestPasswordReset).toBe('function')
      expect(typeof rendered.auth.updatePassword).toBe('function')
      expect(typeof rendered.auth.resendConfirmation).toBe('function')

      await rendered.act(async () => {
        await rendered.auth.requestPasswordReset('fan@example.com', 'captcha-1')
        await rendered.auth.updatePassword('new-password')
        await rendered.auth.resendConfirmation('fan@example.com', 'captcha-2')
      })

      expect(mock.calls).toEqual([
        [
          'reset',
          'fan@example.com',
          {
            redirectTo: 'https://nandhamusic.pages.dev/reset-password',
            captchaToken: 'captcha-1',
          },
        ],
        ['update', { password: 'new-password' }],
        [
          'resend',
          {
            type: 'signup',
            email: 'fan@example.com',
            options: {
              emailRedirectTo: 'https://nandhamusic.pages.dev/login',
              captchaToken: 'captcha-2',
            },
          },
        ],
      ])
    } finally {
      await rendered.cleanup()
    }
  })

  it('returns an error object instead of throwing when Supabase throws', async () => {
    const rendered = await renderAuth()
    try {
      mock.throwNext = true
      let result
      await rendered.act(async () => {
        result = await rendered.auth.requestPasswordReset('fan@example.com', null)
      })
      expect(result.error?.message).toBe('network down')
    } finally {
      await rendered.cleanup()
    }
  })

  it('flags an unexpected session loss, dismisses it, and stays silent on explicit sign-out', async () => {
    mock.sessionUser = { id: 'u1', email: 'fan@example.com', app_metadata: {} }
    const rendered = await renderAuth()
    try {
      expect(rendered.auth.user?.id).toBe('u1')
      expect(rendered.auth.sessionExpired).toBe(false)

      await rendered.act(async () => {
        mock.listener('SIGNED_OUT', null)
        await new Promise((r) => setTimeout(r, 20))
      })
      expect(rendered.auth.user).toBeNull()
      expect(rendered.auth.sessionExpired).toBe(true)

      await rendered.act(async () => {
        rendered.auth.dismissSessionExpired()
      })
      expect(rendered.auth.sessionExpired).toBe(false)

      // Sign back in (auth event), then explicit sign-out: no banner.
      await rendered.act(async () => {
        mock.listener('SIGNED_IN', { user: mock.sessionUser })
        await new Promise((r) => setTimeout(r, 20))
      })
      expect(rendered.auth.user?.id).toBe('u1')
      await rendered.act(async () => {
        await rendered.auth.signOut()
        await new Promise((r) => setTimeout(r, 20))
      })
      expect(rendered.auth.sessionExpired).toBe(false)
    } finally {
      await rendered.cleanup()
    }
  })
})

// Review #5: an auth event's blocked check (network RPC) that resolves
// AFTER the user signed out used to call setUser(sbUser) — the UI was
// signed in again with no session.
describe('AuthProvider apply ordering (review #5)', () => {
  it('a late blocked check never re-sets the user after sign-out', async () => {
    mock.sessionUser = { id: 'u1', email: 'fan@example.com', app_metadata: {} }
    const rendered = await renderAuth()
    try {
      expect(rendered.auth.user?.id).toBe('u1')
      let release
      mock.rpcImpl = () =>
        new Promise((res) => {
          release = () => res({ data: false, error: null })
        })
      await rendered.act(async () => {
        // TOKEN_REFRESHED: its blocked check stays in flight…
        mock.listener('TOKEN_REFRESHED', { user: mock.sessionUser })
        await new Promise((r) => setTimeout(r, 5))
      })
      mock.rpcImpl = null
      await rendered.act(async () => {
        // …the user signs out…
        await rendered.auth.signOut()
        await new Promise((r) => setTimeout(r, 5))
      })
      expect(rendered.auth.user).toBeNull()
      await rendered.act(async () => {
        // …and only then does the old check resolve.
        release()
        await new Promise((r) => setTimeout(r, 20))
      })
      expect(rendered.auth.user).toBeNull()
    } finally {
      await rendered.cleanup()
    }
  })

  it('a failed sign-out re-arms the session-expiry banner', async () => {
    mock.sessionUser = { id: 'u1', email: 'fan@example.com', app_metadata: {} }
    const rendered = await renderAuth()
    try {
      mock.signOutError = { message: 'network down' }
      let result
      await rendered.act(async () => {
        result = await rendered.auth.signOut()
      })
      expect(result.error?.message).toBe('network down')
      expect(rendered.auth.user?.id).toBe('u1')
      mock.signOutError = null
      // The session later dies for real: the banner must show.
      await rendered.act(async () => {
        mock.listener('SIGNED_OUT', null)
        await new Promise((r) => setTimeout(r, 20))
      })
      expect(rendered.auth.sessionExpired).toBe(true)
    } finally {
      await rendered.cleanup()
    }
  })
})

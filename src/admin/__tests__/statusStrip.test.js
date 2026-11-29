// StatusStrip regression test (PR #18, 28 Nov 2026).
//
// The admin data-source bar flashed "Fallback demo data" for several
// seconds on a cold /admin load: the strip booted its label from
// getCatalogSource(), whose boot value was 'fallback' until the first
// fetch settled, and the health snapshot mapped anything that was not
// 'supabase' to the fallback label. The fix: the source boots
// 'unknown', the snapshot maps 'unknown' to a neutral "Checking…"
// loading label, and the strip subscribes so it flips the moment
// the first fetch settles. These tests render the REAL StatusStrip
// in jsdom with a controllable source and a storage probe that
// never resolves — and fail on the old strip + old snapshot, where
// the fallback wording appeared before anything had settled.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { installDom } from '../../lib/__tests__/testHelpers.js'

// Mutable mock catalog source (one file, one module registry): each
// test sets the source before rendering; `set` notifies subscribers
// like the real setCatalogSource does.
const mockCatalog = vi.hoisted(() => ({
  source: 'unknown',
  settled: false,
  listeners: new Set(),
  set(source) {
    this.source = source
    this.settled = true
    for (const listener of [...this.listeners]) listener(source)
  },
  reset() {
    this.source = 'unknown'
    this.settled = false
    this.listeners = new Set()
  },
}))

vi.mock('../../lib/supabaseCatalog.js', () => ({
  getCatalogSource: () => mockCatalog.source,
  isCatalogSourceSettled: () => mockCatalog.settled,
  onCatalogSourceChange: (listener) => {
    mockCatalog.listeners.add(listener)
    if (mockCatalog.settled) listener(mockCatalog.source)
    return () => {
      mockCatalog.listeners.delete(listener)
    }
  },
}))

vi.mock('../../lib/supabase.js', () => ({ supabase: null }))

// Real getHealthSnapshot; the storage probe never resolves, so the
// strip cannot lean on the probe to fix its label — the source
// subscription alone must drive it. The DB + Edge Function probes
// (item #4) are stubbed the same way: they must never do live
// network in this test (Vitest loads .env, so the real Edge Function
// URL would be probed otherwise).
vi.mock('../lib/adminHealth.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    checkStorageHealth: () => new Promise(() => {}),
    checkDatabaseHealth: () => new Promise(() => {}),
    checkEdgeFunctionHealth: () => new Promise(() => {}),
  }
})

vi.mock('../../lib/supabaseAdmin.js', () => ({
  getAdminRoleWarning: () => false,
  onAdminRoleWarning: () => () => {},
}))

vi.mock('../../lib/auth.jsx', () => ({
  useAuth: () => ({
    user: { id: 'admin-user-id', email: 'officialnandhamusic@gmail.com' },
    role: 'admin',
    isAdmin: true,
    loading: false,
    signOut: async () => {},
  }),
}))

vi.mock('../../lib/i18n.js', () => ({
  useI18n: () => ({ lang: 'en', setLang: () => {}, t: (k) => k, tp: (k) => k, locales: ['en'] }),
}))

async function renderStrip() {
  installDom('https://nandhamusic.pages.dev/admin')
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { default: StatusStrip } = await import('../components/StatusStrip.jsx')

  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(h(StatusStrip))
  })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50))
  })
  return {
    container,
    act,
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    },
  }
}

describe('StatusStrip (no demo data flash)', () => {
  beforeEach(() => {
    mockCatalog.reset()
  })

  // Renders the strip — optionally after settling the source first —
  // and asserts it shows `present` and never any fallback wording or
  // the `absent` keys. The three settled-state tests below share this
  // shape; only the source, the shown key and the hidden keys differ.
  async function expectStripLabel({ source = null, present, absent = [] }) {
    if (source) mockCatalog.set(source)
    const { container, cleanup } = await renderStrip()
    try {
      expect(container.innerHTML).toContain(present)
      expect(container.innerHTML).not.toContain('admin.statusDataFallback')
      expect(container.innerHTML).not.toContain('Fallback demo data')
      expect(container.innerHTML).not.toContain('Demo data')
      for (const key of absent) expect(container.innerHTML).not.toContain(key)
    } finally {
      await cleanup()
    }
  }

  it('never shows demo/fallback wording while the catalog has not settled', async () => {
    await expectStripLabel({ present: 'admin.statusDataLoading' })
  })

  it('shows "Supabase connected" once the source settles to supabase', async () => {
    await expectStripLabel({
      source: 'supabase',
      present: 'admin.statusDataLive',
      absent: ['admin.statusDataLoading'],
    })
  })

  it('shows the honest error label once the source settles to error', async () => {
    await expectStripLabel({
      source: 'error',
      present: 'admin.statusDataError',
      absent: ['admin.statusDataLoading'],
    })
  })

  it('flips from "Checking…" to "Supabase connected" the moment the source settles after mount', async () => {
    const { container, act, cleanup } = await renderStrip()
    try {
      expect(container.innerHTML).toContain('admin.statusDataLoading')
      await act(async () => {
        mockCatalog.set('supabase')
      })
      expect(container.innerHTML).toContain('admin.statusDataLive')
      expect(container.innerHTML).not.toContain('admin.statusDataLoading')
      expect(container.innerHTML).not.toContain('admin.statusDataFallback')
    } finally {
      await cleanup()
    }
  })
})

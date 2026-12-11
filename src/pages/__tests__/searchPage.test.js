// Search page (10 Dec 2026): stale server results + clearing.
// 1. While the next query's search_tracks RPC was in flight, the page
//    kept rendering the PREVIOUS query's server rows (top-result hero
//    included) as the new query's results.
// 2. Out-of-order answers: an older, slower response must never
//    overwrite a newer query's results.
// 3. Clearing the box waited out the 300 ms debounce, so the previous
//    query's results / empty-state suggestions lingered after clear.
// Renders the REAL Search page in jsdom with the RPC client mocked.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { installDom, mockVaazhvinil, mockMalaiyoram } from '../../lib/__tests__/testHelpers.js'

vi.setConfig({ testTimeout: 20000 })

const state = vi.hoisted(() => ({
  tracks: [],
  // query -> { promise, resolve, reject }
  pending: new Map(),
  serverCalls: [],
  suggestions: [],
  deferred() {
    let resolve
    let reject
    const promise = new Promise((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
  },
}))

vi.mock('../../lib/supabaseCatalog.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    useTracks: () => ({ data: state.tracks, isLoading: false, isError: false, refetch: () => {} }),
  }
})

vi.mock('../../lib/serverSearch.js', () => ({
  addRecentSearchSynced: async () => [],
  removeRecentSearchSynced: async () => [],
  clearRecentSearchesSynced: async () => [],
  fetchSearchSuggestions: async () => state.suggestions,
  searchTracksServer: (q) => {
    state.serverCalls.push(q)
    if (!state.pending.has(q)) state.pending.set(q, state.deferred())
    return state.pending.get(q).promise
  },
}))

vi.mock('../../lib/i18n.js', () => ({
  useI18n: () => ({ lang: 'en', setLang: () => {}, t: (k) => k, tp: (k) => k, locales: ['en'] }),
}))
vi.mock('../../lib/auth.jsx', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('../../lib/adminStore.js', () => ({ recordNoResultSearch: () => {} }))
vi.mock('../../lib/analytics.js', () => ({ track: () => {}, ANALYTICS_EVENTS: { SEARCH_NO_RESULTS: 'x' } }))
vi.mock('../../lib/recentSearches.js', () => ({ getRecentSearches: () => [] }))
vi.mock('../../lib/pageMeta.js', () => ({ setPageMeta: () => {}, resetPageMeta: () => {} }))
vi.mock('../../player/usePlayer.js', () => ({ usePlayer: () => ({ play: () => {} }) }))
vi.mock('../../components/TrackRow.jsx', async () => {
  const { createElement: h } = await import('react')
  return { default: (props) => h('div', { 'data-row': props.track?.id }, props.track?.titleEn) }
})
vi.mock('../../components/EmptyState.jsx', async () => {
  const { createElement: h } = await import('react')
  return {
    default: (props) => h('div', { 'data-empty': '1' }, props.title, props.action),
    Skeleton: () => h('div', { 'data-skeleton': '1' }),
  }
})
vi.mock('../../components/Icons.jsx', () => ({ default: () => null }))
vi.mock('../../components/Spinner.jsx', () => ({ default: () => null }))

const serverOnly = {
  id: 'server-only-hit',
  slug: 'server-only-hit',
  titleEn: 'Server Only Hit',
  titleTa: '',
  artist: 'Nandha Music',
  status: 'published',
}

async function renderSearch() {
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter } = await import('react-router-dom')
  const { default: Search } = await import('../Search.jsx')
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(h(MemoryRouter, { initialEntries: ['/search'] }, h(Search)))
  })
  const settle = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
  return {
    container,
    act,
    settle,
    rows: () => [...container.querySelectorAll('[data-row]')].map((el) => el.getAttribute('data-row')),
    async type(value, waitMs = 350) {
      const input = container.querySelector('input[type="search"]')
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      await act(async () => {
        setter.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await settle(waitMs)
    },
    async answer(q, tracks) {
      await act(async () => {
        state.pending.get(q).resolve({ tracks, source: 'server' })
        await Promise.resolve()
      })
      await settle(10)
    },
    cleanup: async () => {
      await act(async () => { root.unmount() })
      container.remove()
    },
  }
}

describe('Search page: stale results + clear', () => {
  beforeEach(() => {
    installDom('https://nandhamusic.pages.dev/search')
    localStorage.clear()
    state.tracks = [mockVaazhvinil(), mockMalaiyoram()]
    state.pending = new Map()
    state.serverCalls = []
    state.suggestions = []
  })

  it("never shows the previous query's server rows while the next query is in flight", async () => {
    const page = await renderSearch()
    try {
      await page.type('vaazh')
      await page.answer('vaazh', [serverOnly])
      expect(page.rows()).toEqual([serverOnly.id])

      // Next query settles; its RPC has not answered yet.
      await page.type('malai')
      expect(state.serverCalls).toContain('malai')
      expect(page.rows()).not.toContain(serverOnly.id)
      expect(page.container.textContent).not.toContain('Server Only Hit')
      // The on-device matcher answers for the CURRENT query meanwhile.
      expect(page.rows()).toContain('malaiyoram-veesiya-kaatre')
    } finally {
      await page.cleanup()
    }
  })

  it('an older, slower answer never overwrites a newer query', async () => {
    const page = await renderSearch()
    try {
      await page.type('vaazh')
      await page.type('malai')
      // The newer query answers first, then the stale one lands.
      await page.answer('malai', [mockMalaiyoram()])
      await page.answer('vaazh', [serverOnly])
      expect(page.rows()).toEqual(['malaiyoram-veesiya-kaatre'])
    } finally {
      await page.cleanup()
    }
  })

  it('clearing the box drops results and suggestions at once (no 300 ms linger)', async () => {
    state.suggestions = [mockVaazhvinil()]
    const page = await renderSearch()
    try {
      await page.type('zzzz')
      await page.answer('zzzz', [])
      expect(page.container.querySelector('[data-empty]')).not.toBeNull()
      expect(page.rows()).toEqual(['vaazhvinil-orumurayenum'])

      const clear = page.container.querySelector('button[aria-label="common.clear"]')
      await page.act(async () => {
        clear.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      })
      // Well inside the 300 ms debounce window.
      await page.settle(10)
      expect(page.container.querySelector('[data-empty]')).toBeNull()
      expect(page.rows()).toEqual([])
      expect(page.container.textContent).toContain('home.browseGenre')
    } finally {
      await page.cleanup()
    }
  })
})

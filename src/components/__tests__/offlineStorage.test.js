// OfflineStorage meter (item 19).
//
// Renders device storage used vs quota, the downloads total, queued
// plays awaiting sync, and a two-tap remove-all. Mocks the pwa +
// playSync reads; the i18n mock interpolates like the real one so
// the meter text is asserted exactly.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { installDom } from '../../lib/__tests__/testHelpers.js'

const { pwaState, queueState } = vi.hoisted(() => ({
  pwaState: {
    pinned: [],
    sizes: [],
    estimate: { supported: true, used: 200000, quota: 1000000 },
    clearCalls: 0,
  },
  queueState: { entries: [] },
}))

vi.mock('../../lib/pwa.js', () => ({
  getPinnedTracks: async () => pwaState.pinned,
  getPinnedSizes: async () => pwaState.sizes,
  getStorageEstimate: async () => pwaState.estimate,
  clearAudioCache: async () => {
    pwaState.clearCalls += 1
    return { ok: true }
  },
}))
vi.mock('../../lib/playSync.js', () => ({
  readPlayQueue: () => queueState.entries,
}))
vi.mock('../../lib/i18n.js', () => ({
  useI18n: () => ({
    t: (k, vars) => {
      const strings = {
        'offline.storageUsed': `${vars?.used} of ${vars?.quota} used`,
        'offline.storageUnknown': 'Storage usage is unavailable on this browser',
        'offline.removeAll': 'Remove all downloads',
        'offline.removedAll': 'All downloads removed',
        'settings.clearConfirm': 'Tap again to confirm — this cannot be undone.',
      }
      return strings[k] ?? k
    },
    tp: (k, n) => {
      if (k === 'playlists.tracks') return n === 1 ? '1 song' : `${n} songs`
      if (k === 'offline.queuedPlays') {
        return n === 1
          ? '1 play waiting to sync when you’re back online'
          : `${n} plays waiting to sync when you’re back online`
      }
      return k
    },
  }),
}))

async function renderMeter() {
  installDom('https://nandhamusic.pages.dev/')
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { default: OfflineStorage } = await import('../../components/OfflineStorage.jsx')

  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(h(OfflineStorage))
  })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 10))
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
  pwaState.pinned = [
    { trackId: 'a', title: 'Song A', pinnedAt: Date.now() },
    { trackId: 'b', title: 'Song B', pinnedAt: Date.now() },
  ]
  pwaState.sizes = [
    { trackId: 'a', bytes: 123456 },
    { trackId: 'b', bytes: 654321 },
  ]
  pwaState.estimate = { supported: true, used: 200000, quota: 1000000 }
  pwaState.clearCalls = 0
  queueState.entries = [{ trackId: 'a', count: 2, queuedAt: 1 }]
})

describe('OfflineStorage meter (item 19)', () => {
  it('shows used vs quota, downloads total and queued plays', async () => {
    const rendered = await renderMeter()
    try {
      const text = rendered.container.textContent
      // 200000 B = 195.3 KB of 1000000 B = 976.6 KB.
      expect(text).toContain('195.3 KB of 976.6 KB used')
      // 123456 + 654321 = 777777 B = 759.5 KB across 2 songs.
      expect(text).toContain('2 songs · 759.5 KB')
      expect(text).toContain('2 plays waiting to sync when you’re back online')
      const fill = rendered.container.querySelector('.storage-meter__fill')
      expect(fill.style.width).toBe('20%')
    } finally {
      await rendered.cleanup()
    }
  })

  it('shows the unsupported message when the estimate API is missing', async () => {
    pwaState.estimate = { supported: false, used: null, quota: null }
    const rendered = await renderMeter()
    try {
      expect(rendered.container.textContent).toContain(
        'Storage usage is unavailable on this browser',
      )
      expect(rendered.container.querySelector('.storage-meter')).toBeNull()
    } finally {
      await rendered.cleanup()
    }
  })

  it('remove-all needs two taps and then calls clearAudioCache', async () => {
    const rendered = await renderMeter()
    try {
      const button = [...rendered.container.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Remove all downloads'),
      )
      expect(button).toBeTruthy()
      await rendered.act(async () => {
        button.click()
        await new Promise((r) => setTimeout(r, 10))
      })
      expect(pwaState.clearCalls).toBe(0)
      expect(rendered.container.textContent).toContain('Tap again to confirm')
      await rendered.act(async () => {
        button.click()
        await new Promise((r) => setTimeout(r, 10))
      })
      expect(pwaState.clearCalls).toBe(1)
      expect(rendered.container.textContent).toContain('All downloads removed')
    } finally {
      await rendered.cleanup()
    }
  })
})

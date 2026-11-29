// AartiAlarmWatcher regression tests (29 Nov 2026).
//
// The alarm used to fire Vaazhvinil over whatever the user had just
// started: a fresh profile past 06:00 fires on the first 30s tick, so
// a guest's first Play tap on Malaiyoram lost the race and Vaazhvinil
// played instead (live-verified 29 Nov; 2nd click correct because the
// alarm had marked itself fired). The watcher must never hijack active
// playback — while the user is listening, or their tap is still
// loading, the tick is skipped without marking fired, so the alarm
// retries on the next tick once playback stops.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { installDom } from '../../lib/__tests__/testHelpers.js'

vi.setConfig({ testTimeout: 20000 })

const playerState = vi.hoisted(() => ({
  play: null,
  isPlaying: false,
  isLoading: false,
}))
const mockTracks = vi.hoisted(() => [
  {
    id: 'vaazhvinil-orumurayenum',
    titleTa: 'வாழ்வினில் ஒருமுறையேனும்',
    titleEn: 'Vaazhvinil Orumurayenum',
  },
])

vi.mock('../../lib/i18n.js', () => ({ useI18n: () => ({ t: (k) => k }) }))
vi.mock('../../data/catalog.js', () => ({ REAL_TRACK_ID: 'vaazhvinil-orumurayenum' }))
vi.mock('../../lib/supabaseCatalog.js', () => ({ useTracks: () => ({ data: mockTracks }) }))
vi.mock('../../player/usePlayer.js', () => ({ usePlayer: () => playerState }))

async function renderWatcher() {
  installDom('https://nandhamusic.pages.dev/')
  // Fresh profile, evening: no saved alarm (default 06:00) and no
  // fired mark, so shouldFireAarti is true on the first tick.
  localStorage.clear()
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { default: AartiAlarmWatcher } = await import('../AartiAlarmWatcher.jsx')
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(h(AartiAlarmWatcher, {}))
  })
  return {
    act,
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    },
  }
}

describe('AartiAlarmWatcher', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // 21:00 IST — past the 06:00 default alarm time.
    vi.setSystemTime(new Date('2026-11-29T21:00:00+05:30'))
    playerState.play = vi.fn()
    playerState.isPlaying = false
    playerState.isLoading = false
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it('fires Vaazhvinil when nothing is playing', async () => {
    const { act, cleanup } = await renderWatcher()
    try {
      await act(async () => {
        vi.advanceTimersByTime(30000)
      })
      expect(playerState.play).toHaveBeenCalledTimes(1)
      expect(playerState.play).toHaveBeenCalledWith(mockTracks[0], [mockTracks[0]])
      // Marked fired: the next tick does not fire again.
      await act(async () => {
        vi.advanceTimersByTime(30000)
      })
      expect(playerState.play).toHaveBeenCalledTimes(1)
    } finally {
      await cleanup()
    }
  })

  it('does not fire while the user is playing, and fires later once stopped', async () => {
    playerState.isPlaying = true
    const { act, cleanup } = await renderWatcher()
    try {
      await act(async () => {
        vi.advanceTimersByTime(30000)
      })
      expect(playerState.play).not.toHaveBeenCalled()
      // Not marked fired while skipped: stopping lets it fire.
      playerState.isPlaying = false
      await act(async () => {
        vi.advanceTimersByTime(30000)
      })
      expect(playerState.play).toHaveBeenCalledTimes(1)
    } finally {
      await cleanup()
    }
  })

  it('does not fire while a Play tap is still loading', async () => {
    playerState.isLoading = true
    const { act, cleanup } = await renderWatcher()
    try {
      await act(async () => {
        vi.advanceTimersByTime(30000)
      })
      expect(playerState.play).not.toHaveBeenCalled()
      playerState.isLoading = false
      await act(async () => {
        vi.advanceTimersByTime(30000)
      })
      expect(playerState.play).toHaveBeenCalledTimes(1)
    } finally {
      await cleanup()
    }
  })
})

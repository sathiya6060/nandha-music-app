// Player double-tap regression tests (28 Nov 2026 live-verify, PR #17).
//
// Live (build mx0g0qx4, guest on Home): two taps ~466 ms apart on
// Malaiyoram's Play button left the player STOPPED at 0:00 with the
// Play button showing. Root cause: the warm signed-URL mint resolves
// in ~0 ms (cached URL), so PR #16's isLoading no-op — which only
// covers the mint window — had already cleared, and the second tap
// either reloaded the track through play() (new mint, src reset) or
// toggled Pause through playPause(). The fix: a Play request stamps
// a timestamp, and a second Play for the SAME track while loading,
// or within DOUBLE_TAP_GRACE_MS (700 ms) after the request, is a
// duplicate tap and is ignored; a Pause inside the grace window is
// ignored too. A different track still switches at once, and a
// deliberate Pause / restart after the grace window still works.
//
// These tests render the REAL PlayerProvider in jsdom and drive its
// real play() / playPause() — and fail on the old code (proven by
// revert-verify: without the fix the second tap mints again and the
// pause lands). Real waits are used (~50 ms settle, 800 ms to pass
// the grace window) instead of mocked clocks.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  installDom,
  mockVaazhvinil,
  mockMalaiyoram,
} from '../../lib/__tests__/testHelpers.js'

vi.mock('../../lib/auth.jsx', () => ({
  useAuth: () => ({ user: null, isAdmin: false, loading: false }),
}))

vi.mock('../../lib/cache.js', () => ({
  recordPlay: () => {},
  flushPlays: async () => {},
}))

// Mutable so the preview-end test can offer a catalog for the
// radio advance to pick from (with an empty catalog the old code
// also stops, and the test would not discriminate).
const mockCatalog = vi.hoisted(() => ({ data: [] }))

vi.mock('../../lib/supabaseCatalog.js', () => ({
  useTracks: () => ({ data: mockCatalog.data, isLoading: false }),
}))

// Mutable so the preview-end test can offer a radio candidate.
const mockMixes = vi.hoisted(() => ({ candidates: [] }))

vi.mock('../../lib/mixes.js', () => ({
  getRadioCandidates: () => mockMixes.candidates,
}))

vi.mock('../../lib/pwa.js', () => ({
  getPinnedAudioBlobUrl: async () => null,
}))

vi.mock('../../lib/i18n.js', () => ({
  useI18n: () => ({ lang: 'en', setLang: () => {}, t: (k) => k, tp: (k) => k, locales: ['en'] }),
}))

vi.mock('../../lib/toast.jsx', () => ({
  useToast: () => null,
}))

vi.mock('../../lib/userLibrary.js', () => ({
  syncLike: async () => ({ ok: false }),
}))

// The signed-audio mock counts mints — the double-tap tests assert a
// second tap does NOT mint again.
const mockSignedAudio = vi.hoisted(() => ({
  isSigned: false,
  mintCalls: 0,
  resolveImpl: async () => 'https://example.test/audio.mp3',
}))

vi.mock('../../lib/signedAudio.js', () => ({
  resolvePlayableUrl: (...args) => {
    mockSignedAudio.mintCalls += 1
    return mockSignedAudio.resolveImpl(...args)
  },
  isSignedTrack: () => mockSignedAudio.isSigned,
  dropSignedAudioUrl: () => {},
  dropAllSignedAudioUrls: () => {},
  fileNameOf: (t) => t?.id || '',
}))

const malaiyoram = mockMalaiyoram()
const vaazhvinil = mockVaazhvinil()

async function renderPlayer() {
  installDom('https://nandhamusic.pages.dev/', { media: true })
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { PlayerProvider, usePlayer } = await import('../PlayerContext.jsx')

  let latestPlayer = null
  function Probe() {
    latestPlayer = usePlayer()
    return null
  }

  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(h(PlayerProvider, null, h(Probe)))
  })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50))
  })
  // Count audio.load() calls: a duplicate Play reloads the element
  // (src reset + load), which is what stops the song in a real
  // browser. The mock's load is a no-op, so wrap it to count.
  const audioEl = container.querySelector('audio')
  const origLoad = window.HTMLMediaElement.prototype.load
  let loadCalls = 0
  window.HTMLMediaElement.prototype.load = function (...args) {
    loadCalls += 1
    return origLoad.apply(this, args)
  }
  return {
    get player() {
      return latestPlayer
    },
    act,
    container,
    audioEl,
    get loadCalls() {
      return loadCalls
    },
    cleanup: async () => {
      window.HTMLMediaElement.prototype.load = origLoad
      await act(async () => {
        root.unmount()
      })
      container.remove()
    },
  }
}

beforeEach(() => {
  mockSignedAudio.isSigned = false
  mockSignedAudio.mintCalls = 0
  mockSignedAudio.resolveImpl = async () => 'https://example.test/audio.mp3'
  mockMixes.candidates = []
  mockCatalog.data = []
})

describe('PlayerProvider double-tap (PR #17)', () => {
  it('a second Play tap ~50 ms later does NOT re-mint or reload the same track', async () => {
    const rendered = await renderPlayer()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram])
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.player.isPlaying).toBe(true)
      expect(mockSignedAudio.mintCalls).toBe(1)
      const loadsAfterFirst = rendered.loadCalls
      expect(loadsAfterFirst).toBe(1)

      // The live double-tap: a second tap ~466 ms after the first.
      // Here the gap is ~50 ms — well inside the grace window.
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram])
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(mockSignedAudio.mintCalls).toBe(1)
      expect(rendered.loadCalls).toBe(loadsAfterFirst)
      expect(rendered.player.isPlaying).toBe(true)
      expect(rendered.player.track?.id).toBe('malaiyoram-veesiya-kaatre')

      // Past the grace window, a tap restarts the track as before.
      await new Promise((r) => setTimeout(r, 800))
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram])
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(mockSignedAudio.mintCalls).toBe(2)
      expect(rendered.player.isPlaying).toBe(true)
    } finally {
      await rendered.cleanup()
    }
  })

  it('a Pause tap inside the grace window does NOT stop the track that just started', async () => {
    const rendered = await renderPlayer()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram])
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.player.isPlaying).toBe(true)
      // jsdom's media mock never flips `paused` — simulate the real
      // browser element, which reports paused=false while playing,
      // so playPause takes its pause branch.
      Object.defineProperty(rendered.audioEl, 'paused', {
        get: () => false,
        configurable: true,
      })

      // The live second tap: pause ~50 ms after Play started.
      await rendered.act(async () => {
        rendered.player.playPause()
        await new Promise((r) => setTimeout(r, 20))
      })
      expect(rendered.player.isPlaying).toBe(true)

      // A deliberate Pause after the grace window still pauses.
      await new Promise((r) => setTimeout(r, 800))
      await rendered.act(async () => {
        rendered.player.playPause()
        await new Promise((r) => setTimeout(r, 20))
      })
      expect(rendered.player.isPlaying).toBe(false)
    } finally {
      await rendered.cleanup()
    }
  })

  it('playing a DIFFERENT track still switches immediately (guard is same-track only)', async () => {
    const rendered = await renderPlayer()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram, vaazhvinil])
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.player.isPlaying).toBe(true)
      await rendered.act(async () => {
        rendered.player.play(vaazhvinil, [malaiyoram, vaazhvinil])
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(mockSignedAudio.mintCalls).toBe(2)
      expect(rendered.player.track?.id).toBe('vaazhvinil-orumurayenum')
      expect(rendered.player.isPlaying).toBe(true)
    } finally {
      await rendered.cleanup()
    }
  })
})

describe('Guest preview end never advances (PR #17)', () => {
  it("a guest preview ending does NOT auto-advance to the next song, even when 'ended' fires", async () => {
    // Radio would offer Vaazhvinil after a natural end — the guard
    // must stop the advance when the 5s preview gate already fired.
    // The catalog must be non-empty or pickRadioCandidate returns
    // null before the mocked getRadioCandidates is even consulted.
    mockMixes.candidates = [vaazhvinil]
    mockCatalog.data = [malaiyoram, vaazhvinil]
    const rendered = await renderPlayer()
    try {
      await rendered.act(async () => {
        rendered.player.play(malaiyoram, [malaiyoram])
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.player.isPlaying).toBe(true)
      expect(mockSignedAudio.mintCalls).toBe(1)

      // Drive the guest preview to its 5s end via the real
      // timeupdate gate.
      await rendered.act(async () => {
        rendered.audioEl.currentTime = 5
        rendered.audioEl.dispatchEvent(new Event('timeupdate'))
        await new Promise((r) => setTimeout(r, 20))
      })
      expect(rendered.player.previewEnded).toBe(true)
      expect(rendered.player.isPlaying).toBe(false)

      // 'ended' firing now (spurious, or a short media load) must
      // stop on Malaiyoram — never advance to Vaazhvinil.
      await rendered.act(async () => {
        rendered.audioEl.dispatchEvent(new Event('ended'))
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.player.track?.id).toBe('malaiyoram-veesiya-kaatre')
      expect(mockSignedAudio.mintCalls).toBe(1)
      expect(rendered.player.previewEnded).toBe(true)
    } finally {
      await rendered.cleanup()
    }
  })
})

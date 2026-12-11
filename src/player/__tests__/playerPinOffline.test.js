// Offline pinned playback (item 19).
//
// The player must serve a pinned track from its cached bytes when
// offline — but ONLY for a signed-in user. A guest offline gets no
// pinned blob (the fail-closed gate in pwa.js) and falls through to
// the signed-URL mint, which fails offline with "Could not play".
// These tests render the REAL PlayerProvider in jsdom and call its
// real play() with navigator.onLine stubbed false.
import { describe, it, expect, beforeEach } from 'vitest'
import './playerTestMocks.js'
import {
  mockVaazhvinil,
  playerMockState,
  resetPlayerMockState,
  renderPlayerProvider,
} from '../../lib/__tests__/testHelpers.js'

const track = mockVaazhvinil()

beforeEach(() => {
  resetPlayerMockState()
})

function setOffline() {
  Object.defineProperty(window.navigator, 'onLine', {
    value: false,
    configurable: true,
  })
}

function setOnline() {
  Object.defineProperty(window.navigator, 'onLine', {
    value: true,
    configurable: true,
  })
}

// A pinned track whose catalog row never loaded (offline): Library
// renders it as a synthetic object with no audio fields, so the
// isPlayable gate would reject it before the pinned blob is ever
// tried. Item 19 — when offline, the gate must let it through (the
// blob lookup + signed-in gate in attachSrc is the real check).
const syntheticPinned = {
  id: 'vaazhvinil-orumurayenum',
  titleEn: 'Vaazhvinil Orumurayenum',
  titleTa: 'வாழ்வினில் ஒருமுறையேனும்',
  artist: '',
  pinnedOffline: true,
}

describe('PlayerProvider offline pinned playback (item 19)', () => {
  it('a signed-in user plays the pinned blob while offline', async () => {
    playerMockState.auth.user = { id: 'user-1', email: 'user@example.test' }
    playerMockState.pwa.pinnedBlobUrl = 'blob:fake-pinned-audio'
    const rendered = await renderPlayerProvider()
    try {
      setOffline()
      await rendered.act(async () => {
        rendered.player.play(track, [track])
        await new Promise((r) => setTimeout(r, 50))
      })
      // The player asked for the pinned blob AS a signed-in user…
      expect(playerMockState.pwa.blobCalls).toHaveLength(1)
      expect(playerMockState.pwa.blobCalls[0][1]).toEqual({ isSignedIn: true, userId: 'user-1' })
      // …and attached it to the audio element (no mint attempted).
      expect(rendered.audioEl.src.startsWith('blob:')).toBe(true)
      expect(playerMockState.signedAudio.mintCalls).toBe(0)
      expect(rendered.player.track?.id).toBe(track.id)
    } finally {
      await rendered.cleanup()
    }
  })

  it('a guest offline gets no pinned blob and falls through to the mint', async () => {
    playerMockState.auth.user = null
    playerMockState.pwa.pinnedBlobUrl = 'blob:fake-pinned-audio'
    const rendered = await renderPlayerProvider()
    try {
      setOffline()
      await rendered.act(async () => {
        rendered.player.play(track, [track])
        await new Promise((r) => setTimeout(r, 50))
      })
      // The player passed isSignedIn: false…
      expect(playerMockState.pwa.blobCalls).toHaveLength(1)
      expect(playerMockState.pwa.blobCalls[0][1]).toEqual({ isSignedIn: false, userId: null })
      // …so the gate returned null and the player fell through to
      // the signed-URL mint instead of the cached full song.
      expect(rendered.audioEl.src.startsWith('blob:')).toBe(false)
      expect(playerMockState.signedAudio.mintCalls).toBe(1)
    } finally {
      await rendered.cleanup()
    }
  })

  it('a catalog-less pinned track plays its blob while offline (signed-in)', async () => {
    playerMockState.auth.user = { id: 'user-1', email: 'user@example.test' }
    playerMockState.pwa.pinnedBlobUrl = 'blob:fake-pinned-audio'
    const rendered = await renderPlayerProvider()
    try {
      setOffline()
      await rendered.act(async () => {
        rendered.player.play(syntheticPinned, [syntheticPinned])
        await new Promise((r) => setTimeout(r, 50))
      })
      // The offline gate let the pin through despite no audio URL…
      expect(playerMockState.pwa.blobCalls).toHaveLength(1)
      expect(playerMockState.pwa.blobCalls[0][1]).toEqual({ isSignedIn: true, userId: 'user-1' })
      // …and the blob attached (no mint attempted).
      expect(rendered.audioEl.src.startsWith('blob:')).toBe(true)
      expect(playerMockState.signedAudio.mintCalls).toBe(0)
      expect(rendered.player.track?.id).toBe(syntheticPinned.id)
    } finally {
      await rendered.cleanup()
    }
  })

  it('a catalog-less pinned track stays blocked while online', async () => {
    playerMockState.auth.user = { id: 'user-1', email: 'user@example.test' }
    playerMockState.pwa.pinnedBlobUrl = 'blob:fake-pinned-audio'
    const rendered = await renderPlayerProvider()
    try {
      setOnline()
      await rendered.act(async () => {
        rendered.player.play(syntheticPinned, [syntheticPinned])
        await new Promise((r) => setTimeout(r, 50))
      })
      // Online there is no blob path to try — the gate still rejects
      // a track with no audio URL, and no mint is attempted for it.
      expect(playerMockState.pwa.blobCalls).toHaveLength(0)
      expect(rendered.audioEl.src.startsWith('blob:')).toBe(false)
      expect(playerMockState.signedAudio.mintCalls).toBe(0)
    } finally {
      await rendered.cleanup()
    }
  })

  it('a guest offline gets no blob for a catalog-less pinned track either', async () => {
    playerMockState.auth.user = null
    playerMockState.pwa.pinnedBlobUrl = 'blob:fake-pinned-audio'
    const rendered = await renderPlayerProvider()
    try {
      setOffline()
      await rendered.act(async () => {
        rendered.player.play(syntheticPinned, [syntheticPinned])
        await new Promise((r) => setTimeout(r, 50))
      })
      // The offline gate let the pin through to the blob lookup…
      expect(playerMockState.pwa.blobCalls).toHaveLength(1)
      expect(playerMockState.pwa.blobCalls[0][1]).toEqual({ isSignedIn: false, userId: null })
      // …but the signed-in gate inside it returned null, so no blob
      // attached and the player fell through to the mint.
      expect(rendered.audioEl.src.startsWith('blob:')).toBe(false)
      expect(playerMockState.signedAudio.mintCalls).toBe(1)
    } finally {
      await rendered.cleanup()
    }
  })
})

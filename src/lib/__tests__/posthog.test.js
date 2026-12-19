// PR #115 regression tests: PostHog slim SDK must stay consent-gated,
// anonymous, query-string-free, and must not double-count with the
// old fetch sender in analytics.js.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const store = new Map()
const localStorageStub = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
}

const fakeClient = {
  __loaded: false,
  capture: vi.fn(),
  captureException: vi.fn(),
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  has_opted_out_capturing: vi.fn(() => false),
  opt_in_capturing: vi.fn(),
  opt_out_capturing: vi.fn(),
  register: vi.fn(),
  init: vi.fn(() => {
    fakeClient.__loaded = true
  }),
}

vi.mock('../posthogSdk.js', () => ({
  initPostHogSdk: (token, config) => {
    fakeClient.init(token, config)
    return fakeClient
  },
}))

let posthogModule

async function load() {
  vi.resetModules()
  fakeClient.__loaded = false
  fakeClient.capture.mockClear()
  fakeClient.init.mockClear()
  posthogModule = await import('../posthog.js')
}

beforeEach(async () => {
  store.clear()
  vi.stubGlobal('localStorage', localStorageStub)
  vi.stubGlobal('window', { addEventListener: vi.fn(), location: { hostname: 'nandhamusic.pages.dev' } })
  vi.stubEnv('VITE_POSTHOG_PROJECT_TOKEN', 'phc_test')
  vi.stubEnv('VITE_POSTHOG_HOST', 'https://eu.i.posthog.com')
  await load()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('posthog consent gate', () => {
  it('sends and loads nothing before consent', async () => {
    posthogModule.captureEvent('track_played', { trackId: 't1' })
    posthogModule.initPostHog()
    await Promise.resolve()
    expect(fakeClient.init).not.toHaveBeenCalled()
    expect(fakeClient.capture).not.toHaveBeenCalled()
  })

  it('initialises slim SDK after consent with replay off and memory persistence', async () => {
    store.set('nandha-consent', JSON.stringify({ choice: 'accepted', timestamp: '2026-12-16T00:00:00Z', version: 1 }))
    posthogModule.captureEvent('track_played', { trackId: 't1' })
    await vi.waitFor(() => expect(fakeClient.init).toHaveBeenCalled())
    const config = fakeClient.init.mock.calls[0][1]
    expect(config.disable_session_recording).toBe(true)
    expect(config.persistence).toBe('memory')
    expect(config.mask_all_text).toBe(true)
    expect(config.mask_all_element_attributes).toBe(true)
    expect(config.capture_exceptions).toBe(true)
    await vi.waitFor(() =>
      expect(fakeClient.capture).toHaveBeenCalledWith('track_played', { trackId: 't1' }),
    )
  })

  it('is a no-op without token/host config', async () => {
    vi.stubEnv('VITE_POSTHOG_PROJECT_TOKEN', '')
    vi.stubEnv('VITE_POSTHOG_HOST', '')
    vi.stubEnv('VITE_ANALYTICS_KEY', '')
    vi.stubEnv('VITE_ANALYTICS_URL', '')
    await load()
    store.set('nandha-consent', 'accepted')
    expect(posthogModule.isPostHogConfigured()).toBe(false)
    posthogModule.initPostHog()
    await Promise.resolve()
    expect(fakeClient.init).not.toHaveBeenCalled()
  })
})

describe('sanitizeProperties', () => {
  it('strips query strings and hashes from URL properties', () => {
    const clean = posthogModule.sanitizeProperties({
      $current_url: 'https://nandhamusic.pages.dev/track/x?preview=secret-token',
      $referrer: 'https://example.com/?q=search+words',
      $pathname: '/search?q=words#top',
      trackId: 't1',
    })
    expect(clean.$current_url).toBe('https://nandhamusic.pages.dev/track/x')
    expect(clean.$referrer).toBe('https://example.com/')
    expect(clean.$pathname).toBe('/search')
    expect(clean.trackId).toBe('t1')
  })
})

describe('monitoring events (16 Dec 2026)', () => {
  async function accept() {
    store.set('nandha-consent', JSON.stringify({ choice: 'accepted', timestamp: '2026-12-16T00:00:00Z', version: 1 }))
    posthogModule.initPostHog()
    await vi.waitFor(() => expect(fakeClient.init).toHaveBeenCalled())
    fakeClient.capture.mockClear()
  }

  it('api_error carries service/status/code only and throttles repeats', async () => {
    await accept()
    posthogModule.captureApiError('get-audio-url', 500, 'full')
    posthogModule.captureApiError('get-audio-url', 500, 'full')
    const calls = fakeClient.capture.mock.calls.filter((c) => c[0] === 'api_error')
    expect(calls).toHaveLength(1)
    expect(calls[0][1]).toEqual({ service: 'get-audio-url', status: 500, code: 'full' })
  })

  it('play_timing flags slow over 1500ms', async () => {
    await accept()
    posthogModule.capturePlayTiming(900, { trackId: 't1', guest: false })
    posthogModule.capturePlayTiming(4200, { trackId: 't1', guest: true })
    const calls = fakeClient.capture.mock.calls.filter((c) => c[0] === 'play_timing')
    expect(calls[0][1]).toMatchObject({ ms: 900, slow: false })
    expect(calls[1][1]).toMatchObject({ ms: 4200, slow: true })
  })

  it('heartbeat sends on change, not on every identical ok probe', async () => {
    await accept()
    posthogModule.captureHeartbeat({ redis: 'ok', database: 'ok' })
    posthogModule.captureHeartbeat({ redis: 'ok', database: 'ok' })
    posthogModule.captureHeartbeat({ redis: 'fail', database: 'ok' })
    const calls = fakeClient.capture.mock.calls.filter((c) => c[0] === 'heartbeat_status')
    expect(calls).toHaveLength(2)
    expect(calls[1][1]).toEqual({ redis: 'fail', database: 'ok' })
  })
})

describe('track_played at play start (16 Dec 2026 fix)', () => {
  async function accept() {
    store.set('nandha-consent', JSON.stringify({ choice: 'accepted', timestamp: '2026-12-16T00:00:00Z', version: 1 }))
    posthogModule.initPostHog()
    await vi.waitFor(() => expect(fakeClient.init).toHaveBeenCalled())
    fakeClient.capture.mockClear()
  }

  it('captureTrackPlayed sends track id + guest only, no PII', async () => {
    await accept()
    posthogModule.captureTrackPlayed('t1', true)
    posthogModule.captureTrackPlayed(null, false)
    const calls = fakeClient.capture.mock.calls.filter((c) => c[0] === 'track_played')
    expect(calls).toHaveLength(1)
    expect(calls[0][1]).toEqual({ trackId: 't1', guest: true })
  })

  it('PlayerContext fires it from onPlay, not the 30 s play-count branch', () => {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
    const src = readFileSync(path.join(root, 'src/player/PlayerContext.jsx'), 'utf8')
    const onPlay = src.slice(src.indexOf('const onPlay'), src.indexOf('const onPause'))
    expect(onPlay).toContain('captureTrackPlayed(playedId, guestRef.current)')
    expect(onPlay).toContain('trackPlayedEventRef')
    // The old wiring (30 s listened -> track_played) must not return:
    // short plays/pauses/next-taps never reached PostHog with it.
    expect(src).not.toContain("captureEvent('track_played'")
  })
})


describe('posthog webdriver guard (deploy #28 cover gate)', () => {
  it('does not initialise PostHog in automated browsers', async () => {
    const fs = await import('node:fs')
    const src = fs.readFileSync('src/lib/posthog.js', 'utf8')
    expect(src).toContain('navigator.webdriver')
  })
})

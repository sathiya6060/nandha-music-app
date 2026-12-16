// PR #115 regression tests: PostHog slim SDK must stay consent-gated,
// anonymous, query-string-free, and must not double-count with the
// old fetch sender in analytics.js.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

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

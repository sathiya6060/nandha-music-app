// Item #5 — privacy-friendly analytics (consent-gated, provider-agnostic).
// The module reads localStorage/window/fetch at call time and env via
// import.meta.env, so stub the globals + env per test and import fresh
// (vi.resetModules) for isolation.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const store = new Map()
const localStorageStub = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
}

let fetchCalls
let fetchMock
let analytics

async function loadAnalytics() {
  vi.resetModules()
  analytics = await import('../analytics.js')
}

beforeEach(async () => {
  store.clear()
  fetchCalls = []
  fetchMock = vi.fn(async () => ({ ok: true }))
  fetchMock.mockImplementation(async (url, opts) => {
    fetchCalls.push({ url, opts })
    return { ok: true }
  })
  vi.stubGlobal('localStorage', localStorageStub)
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('window', { location: { href: 'https://nandhamusic.pages.dev/', hostname: 'nandhamusic.pages.dev' } })
  await loadAnalytics()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function consent() {
  store.set('nandha-consent', 'accepted')
}

function configure(provider = 'plausible', url = 'https://plausible.io') {
  vi.stubEnv('VITE_ANALYTICS_PROVIDER', provider)
  vi.stubEnv('VITE_ANALYTICS_URL', url)
  vi.stubEnv('VITE_ANALYTICS_DOMAIN', 'nandhamusic.pages.dev')
}

describe('analytics consent gate', () => {
  it('sends nothing before consent (no choice made)', async () => {
    configure()
    await loadAnalytics()
    analytics.track('play_start', { trackId: 't1' })
    expect(fetchCalls).toHaveLength(0)
  })

  it('sends nothing when consent was declined', async () => {
    configure()
    store.set('nandha-consent', 'declined')
    await loadAnalytics()
    analytics.track('play_start', { trackId: 't1' })
    expect(fetchCalls).toHaveLength(0)
  })

  it('sends the event after consent', async () => {
    configure()
    consent()
    await loadAnalytics()
    analytics.track('play_start', { trackId: 't1', genre: 'Love', guest: true })
    expect(fetchCalls).toHaveLength(1)
    expect(fetchCalls[0].url).toBe('https://plausible.io/api/event')
    const body = JSON.parse(fetchCalls[0].opts.body)
    expect(body.name).toBe('play_start')
    expect(body.props).toEqual({ trackId: 't1', genre: 'Love', guest: true })
    expect(body.domain).toBe('nandhamusic.pages.dev')
  })

  it('is a no-op without provider config even after consent', async () => {
    vi.stubEnv('VITE_ANALYTICS_PROVIDER', '')
    vi.stubEnv('VITE_ANALYTICS_URL', '')
    vi.stubEnv('VITE_ANALYTICS_KEY', '')
    consent()
    await loadAnalytics()
    analytics.track('play_start', { trackId: 't1' })
    expect(fetchCalls).toHaveLength(0)
    expect(analytics.isAnalyticsConfigured()).toBe(false)
    expect(analytics.isAnalyticsEnabled()).toBe(false)
  })

  it('is a no-op for an unknown provider', async () => {
    configure('google-analytics')
    consent()
    await loadAnalytics()
    analytics.track('play_start', { trackId: 't1' })
    expect(fetchCalls).toHaveLength(0)
  })

  it('never throws when the send fails', async () => {
    configure()
    consent()
    fetchMock.mockRejectedValueOnce(new Error('network down'))
    await loadAnalytics()
    expect(() => analytics.track('play_start', { trackId: 't1' })).not.toThrow()
  })

  it('never throws when fetch returns no Promise (S6544 guard)', async () => {
    // A non-Promise fetch stub must not break track(): the rejection
    // handler is attached with optional chaining, never by testing
    // the Promise in a boolean conditional.
    configure()
    consent()
    fetchMock.mockReturnValueOnce(undefined)
    await loadAnalytics()
    expect(() => analytics.track('play_start', { trackId: 't1' })).not.toThrow()
  })
})

describe('analytics provider payloads', () => {
  it('umami posts to /api/send with the event name and data', async () => {
    configure('umami', 'https://stats.example.com')
    vi.stubEnv('VITE_ANALYTICS_KEY', 'website-id-123')
    consent()
    await loadAnalytics()
    analytics.track('like', { trackId: 't2' })
    expect(fetchCalls).toHaveLength(1)
    expect(fetchCalls[0].url).toBe('https://stats.example.com/api/send')
    const body = JSON.parse(fetchCalls[0].opts.body)
    expect(body.type).toBe('event')
    expect(body.payload.name).toBe('like')
    expect(body.payload.data).toEqual({ trackId: 't2' })
    expect(body.payload.website).toBe('website-id-123')
  })

  it('posthog posts to /capture/ as an anonymous distinct id', async () => {
    configure('posthog', 'https://eu.i.posthog.com')
    vi.stubEnv('VITE_ANALYTICS_KEY', 'phc_testkey')
    consent()
    await loadAnalytics()
    analytics.track('signup', {})
    expect(fetchCalls).toHaveLength(1)
    expect(fetchCalls[0].url).toBe('https://eu.i.posthog.com/capture/')
    const body = JSON.parse(fetchCalls[0].opts.body)
    expect(body.event).toBe('signup')
    expect(body.api_key).toBe('phc_testkey')
    expect(body.distinct_id).toBe('anonymous')
  })
})

describe('analytics PII sanitization', () => {
  it('drops emails, user ids, names and query text from payloads', async () => {
    configure()
    consent()
    await loadAnalytics()
    analytics.track('search_no_results', {
      query: 'my secret search',
      queryLength: 16,
      email: 'someone@example.com',
      userId: 'user-123',
      userName: 'Sathiya',
    })
    expect(fetchCalls).toHaveLength(1)
    const body = JSON.parse(fetchCalls[0].opts.body)
    expect(body.props).toEqual({ queryLength: 16 })
    expect(JSON.stringify(body)).not.toContain('secret search')
    expect(JSON.stringify(body)).not.toContain('someone@example.com')
    expect(JSON.stringify(body)).not.toContain('user-123')
    expect(JSON.stringify(body)).not.toContain('Sathiya')
  })

  it('drops email-like values even on allowlisted keys', async () => {
    configure()
    consent()
    await loadAnalytics()
    analytics.track('play_start', { trackId: 'a@b.com', genre: 'Love' })
    expect(fetchCalls).toHaveLength(1)
    const body = JSON.parse(fetchCalls[0].opts.body)
    expect(body.props).toEqual({ genre: 'Love' })
  })

  it('sanitizeProps is a pure allowlist', () => {
    expect(
      analytics.sanitizeProps({ trackId: 't1', genre: 'Love', token: 'sekret', nested: { a: 1 } }),
    ).toEqual({ trackId: 't1', genre: 'Love' })
    expect(analytics.sanitizeProps(null)).toEqual({})
  })
})

describe('consent recording', () => {
  it('records the choice with a timestamp', async () => {
    await loadAnalytics()
    analytics.recordConsent('accepted')
    expect(store.get('nandha-consent')).toBe('accepted')
    const record = analytics.getConsentRecord()
    expect(record.choice).toBe('accepted')
    expect(typeof record.at).toBe('string')
    expect(Number.isNaN(Date.parse(record.at))).toBe(false)
    expect(analytics.hasConsent()).toBe(true)
  })

  it('decline records declined and blocks events', async () => {
    configure()
    await loadAnalytics()
    analytics.recordConsent('declined')
    expect(analytics.getConsentRecord().choice).toBe('declined')
    expect(analytics.hasConsent()).toBe(false)
    analytics.track('play_start', { trackId: 't1' })
    expect(fetchCalls).toHaveLength(0)
  })

  it('getConsentRecord returns null with no record', async () => {
    await loadAnalytics()
    expect(analytics.getConsentRecord()).toBeNull()
    expect(analytics.hasConsent()).toBe(false)
  })
})

describe('analytics configured status (16 Dec 2026 PostHog unknown fix)', () => {
  it('posthog without key is off, not configured/unknown', async () => {
    vi.stubEnv('VITE_ANALYTICS_PROVIDER', 'posthog')
    vi.stubEnv('VITE_ANALYTICS_URL', 'https://eu.i.posthog.com')
    vi.stubEnv('VITE_ANALYTICS_KEY', '')
    await loadAnalytics()
    expect(analytics.isAnalyticsConfigured()).toBe(false)
    expect(analytics.getAnalyticsStatus()).toBe('off')
  })
  it('posthog with key is ok', async () => {
    vi.stubEnv('VITE_ANALYTICS_PROVIDER', 'posthog')
    vi.stubEnv('VITE_ANALYTICS_URL', 'https://eu.i.posthog.com')
    vi.stubEnv('VITE_ANALYTICS_KEY', 'phc_testkey')
    await loadAnalytics()
    expect(analytics.isAnalyticsConfigured()).toBe(true)
    expect(analytics.getAnalyticsStatus()).toBe('ok')
  })
  it('no provider is off', async () => {
    vi.stubEnv('VITE_ANALYTICS_PROVIDER', '')
    vi.stubEnv('VITE_ANALYTICS_URL', '')
    vi.stubEnv('VITE_ANALYTICS_KEY', '')
    await loadAnalytics()
    expect(analytics.getAnalyticsStatus()).toBe('off')
  })
})

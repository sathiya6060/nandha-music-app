// Sentry monitoring (item #4) — unit tests.
//
// The scrubber, release tagging and enablement are pure and tested
// here. initMonitoring is tested with a FAKE @sentry/react module
// (injected via overrides) — the real SDK is never imported in
// vitest, and no event ever leaves the test process.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  scrubSentryEvent,
  scrubSentrySpan,
  getRelease,
  isMonitoringEnabled,
  initMonitoring,
  getMonitoringStatus,
  reportError,
  SENTRY_TRACES_SAMPLE_RATE,
} from '../monitoring.js'
import { getErrors, clearErrors } from '../errors.js'

const DSN = 'https://publickey1234567890@o0.ingest.sentry.io/1234567'

function fakeSentry() {
  return { init: vi.fn(), captureException: vi.fn() }
}

describe('getRelease', () => {
  it('returns the build id unchanged', () => {
    expect(getRelease('mx0t7x3u-d74cc493')).toBe('mx0t7x3u-d74cc493')
  })

  it('maps empty / blank / non-string build ids to unknown', () => {
    expect(getRelease('')).toBe('unknown')
    expect(getRelease('   ')).toBe('unknown')
    expect(getRelease(undefined)).toBe('unknown')
    expect(getRelease(null)).toBe('unknown')
    expect(getRelease(42)).toBe('unknown')
  })
})

describe('isMonitoringEnabled', () => {
  it('is true only for a non-empty DSN string', () => {
    expect(isMonitoringEnabled(DSN)).toBe(true)
    expect(isMonitoringEnabled('')).toBe(false)
    expect(isMonitoringEnabled('   ')).toBe(false)
    expect(isMonitoringEnabled(undefined)).toBe(false)
    expect(isMonitoringEnabled(null)).toBe(false)
  })
})

describe('scrubSentryEvent (beforeSend PII scrubbing)', () => {
  // One dirty event covering every scrub rule; the assertions below
  // share it, each checking its own field.
  function dirtyEvent() {
    return {
      message:
        'login failed for sweetsathiyaseelan@gmail.com with token eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.signature-part-here-ok',
      request: {
        url: 'https://nandhamusic.pages.dev/login?access_token=secret123&next=/admin',
        headers: {
          Authorization: 'Bearer abcdefgh12345678',
          Cookie: 'session=xyz',
          'Content-Type': 'application/json',
        },
      },
      user: {
        id: '11111111-2222-3333-4444-555555555555',
        email: 'someone@example.com',
        username: 'someone',
        ip_address: '1.2.3.4',
      },
      extra: {
        password: 'hunter2',
        apiKey: 'sk-1234567890abcdef',
        safe: 'keep me',
        nested: { token: 'abc', count: 3 },
      },
      breadcrumbs: [
        {
          message: 'user sweetsathiyaseelan@gmail.com clicked play',
          data: { auth: 'Bearer zzzzzzzz12345678' },
        },
      ],
      exception: {
        values: [
          {
            type: 'Error',
            value: 'boom for user a@b.com, key sbp_abcdefghijklmnopqrstuvwxyz1234',
            stacktrace: {
              frames: [
                { filename: 'https://nandhamusic.pages.dev/assets/app.js?token=leakme', module: 'app' },
              ],
            },
          },
        ],
      },
    }
  }

  it('strips emails, JWTs and Supabase keys from messages and exception values', () => {
    const out = scrubSentryEvent(dirtyEvent())
    expect(out.message).toContain('[email]')
    expect(out.message).toContain('[token]')
    expect(out.message).not.toContain('sweetsathiyaseelan@gmail.com')
    expect(out.message).not.toContain('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9')
    const value = out.exception.values[0].value
    expect(value).toContain('[email]')
    expect(value).toContain('[token]')
    expect(value).not.toContain('a@b.com')
    expect(value).not.toContain('sbp_abcdefghijklmnopqrstuvwxyz1234')
  })

  it('scrubs a JWT but keeps a trailing dot-separated part after it', () => {
    const out = scrubSentryEvent({
      message:
        'token eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.signature-part-here-ok.extra',
    })
    expect(out.message).toBe('token [token].extra')
  })

  it('scrubs a long base64url run fast and leaves non-JWT runs untouched (S8786)', () => {
    // A long run with no dots: the old three-segment regex backtracked
    // super-linearly here. The linear scan must finish instantly and
    // change nothing (no dots, so no JWT shape).
    const run = `eyJ${'A'.repeat(50000)}`
    const started = Date.now()
    const out = scrubSentryEvent({ message: `saw ${run} end` })
    expect(Date.now() - started).toBeLessThan(1000)
    expect(out.message).toBe(`saw ${run} end`)
  })

  it('strips URL query strings and redacts auth/cookie headers, keeping safe headers', () => {
    const out = scrubSentryEvent(dirtyEvent())
    expect(out.request.url).toBe('https://nandhamusic.pages.dev/login')
    expect(out.request.headers.Authorization).toBe('[redacted]')
    expect(out.request.headers.Cookie).toBe('[redacted]')
    expect(out.request.headers['Content-Type']).toBe('application/json')
  })

  it('keeps only the user id, dropping email, username and ip', () => {
    const out = scrubSentryEvent(dirtyEvent())
    expect(out.user).toEqual({ id: '11111111-2222-3333-4444-555555555555' })
  })

  it('redacts sensitive-named extra fields but keeps safe ones', () => {
    const out = scrubSentryEvent(dirtyEvent())
    expect(out.extra.password).toBe('[redacted]')
    expect(out.extra.apiKey).toBe('[redacted]')
    expect(out.extra.safe).toBe('keep me')
    expect(out.extra.nested.token).toBe('[redacted]')
    expect(out.extra.nested.count).toBe(3)
  })

  it('scrubs breadcrumb messages and Bearer tokens in breadcrumb data', () => {
    const out = scrubSentryEvent(dirtyEvent())
    expect(out.breadcrumbs[0].message).toContain('[email]')
    expect(out.breadcrumbs[0].message).not.toContain('sweetsathiyaseelan@gmail.com')
    expect(out.breadcrumbs[0].data.auth).toBe('Bearer [token]')
  })

  it('strips query strings from stack-frame file URLs', () => {
    const out = scrubSentryEvent(dirtyEvent())
    expect(out.exception.values[0].stacktrace.frames[0].filename).toBe(
      'https://nandhamusic.pages.dev/assets/app.js',
    )
  })

  it('never mutates the input event', () => {
    const event = dirtyEvent()
    scrubSentryEvent(event)
    expect(event.request.url).toContain('access_token=secret123')
    expect(event.extra.password).toBe('hunter2')
    expect(event.user.email).toBe('someone@example.com')
  })

  it('passes non-object input through unchanged', () => {
    expect(scrubSentryEvent(null)).toBe(null)
    expect(scrubSentryEvent('x')).toBe('x')
  })
})

describe('initMonitoring', () => {
  beforeEach(() => clearErrors())

  it('stays off with no DSN and never touches the SDK', async () => {
    const fake = fakeSentry()
    const status = await initMonitoring({
      dsn: '',
      release: 'nandha-music@12b15067789eacb7aa44f9adbb3b7943e10984a6',
      buildId: 'build-no-dsn',
      commitSha: '12b15067789eacb7aa44f9adbb3b7943e10984a6',
      sentryModule: fake,
    })
    expect(status).toEqual({
      enabled: false,
      release: 'nandha-music@12b15067789eacb7aa44f9adbb3b7943e10984a6',
      buildId: 'build-no-dsn',
      commitSha: '12b15067789eacb7aa44f9adbb3b7943e10984a6',
    })
    expect(fake.init).not.toHaveBeenCalled()
    expect(getMonitoringStatus().enabled).toBe(false)
  })

  it('initialises the SDK with the DSN, the buildId release, and the scrubber', async () => {
    const fake = fakeSentry()
    const status = await initMonitoring({
      dsn: DSN,
      release: 'nandha-music@12b15067789eacb7aa44f9adbb3b7943e10984a6',
      buildId: 'mx0t7x3u-d74cc493',
      commitSha: '12b15067789eacb7aa44f9adbb3b7943e10984a6',
      sentryModule: fake,
    })
    expect(status).toEqual({
      enabled: true,
      release: 'nandha-music@12b15067789eacb7aa44f9adbb3b7943e10984a6',
      buildId: 'mx0t7x3u-d74cc493',
      commitSha: '12b15067789eacb7aa44f9adbb3b7943e10984a6',
    })
    expect(fake.init).toHaveBeenCalledTimes(1)
    const options = fake.init.mock.calls[0][0]
    expect(options.dsn).toBe(DSN)
    expect(options.release).toBe(
      'nandha-music@12b15067789eacb7aa44f9adbb3b7943e10984a6',
    )
    expect(options.tracesSampleRate).toBe(SENTRY_TRACES_SAMPLE_RATE)
    expect(options.sendDefaultPii).toBe(false)
    expect(options.replaysSessionSampleRate).toBe(0)
    expect(typeof options.beforeSend).toBe('function')
    // The wired beforeSend is the scrubber: a dirty event comes out clean.
    const scrubbed = options.beforeSend({ message: 'hi a@b.com' })
    expect(scrubbed.message).toBe('hi [email]')
  })

  it('a throwing SDK init leaves monitoring off and never throws', async () => {
    const fake = { init: vi.fn(() => { throw new Error('bad dsn') }), captureException: vi.fn() }
    const status = await initMonitoring({ dsn: DSN, release: 'build-x', sentryModule: fake })
    expect(status.enabled).toBe(false)
    expect(getMonitoringStatus().enabled).toBe(false)
  })
})

describe('reportError', () => {
  beforeEach(async () => {
    clearErrors()
    // Reset module state to monitoring-off before each test.
    await initMonitoring({ dsn: '', release: 'build-test' })
  })

  it('records to the local ring buffer even with monitoring off', () => {
    reportError(new Error('boom'), { source: 'supabaseCatalog', table: 'tracks', op: 'read' })
    const entries = getErrors()
    expect(entries).toHaveLength(1)
    expect(entries[0].source).toBe('supabaseCatalog')
    expect(entries[0].message).toBe('boom')
    expect(entries[0].table).toBe('tracks')
    expect(entries[0].op).toBe('read')
  })

  it('captures to Sentry with source/table/op tags when initialised', async () => {
    const fake = fakeSentry()
    await initMonitoring({ dsn: DSN, release: 'build-test', sentryModule: fake })
    const err = new Error('mint failed')
    reportError(err, { source: 'signedAudio', table: 'storage', op: 'signed_url_mint' })
    expect(fake.captureException).toHaveBeenCalledTimes(1)
    const [captured, context] = fake.captureException.mock.calls[0]
    expect(captured).toBe(err)
    expect(context.tags).toEqual({
      source: 'signedAudio',
      table: 'storage',
      op: 'signed_url_mint',
    })
    // The ring buffer still gets the entry too.
    expect(getErrors()).toHaveLength(1)
  })

  it('never throws, even when the SDK capture throws', async () => {
    const fake = {
      init: vi.fn(),
      captureException: vi.fn(() => { throw new Error('sentry down') }),
    }
    await initMonitoring({ dsn: DSN, release: 'build-test', sentryModule: fake })
    expect(() => reportError(new Error('x'), { source: 'app' })).not.toThrow()
    expect(getErrors()).toHaveLength(1)
  })

  it('accepts non-Error values without throwing', () => {
    expect(() => reportError('plain string', { source: 'app' })).not.toThrow()
    expect(getErrors()[0].message).toBe('plain string')
  })

  it('normalises plain Supabase objects instead of [object Object]', async () => {
    const fake = fakeSentry()
    await initMonitoring({ dsn: DSN, release: 'build-test', sentryModule: fake })
    reportError(
      {
        message: 'permission denied for table tracks',
        code: '42501',
        status: 403,
        details: 'Failing row contains someone@example.com',
        hint: 'Check the row-level security policy',
      },
      { source: 'supabaseCatalog', table: 'tracks', op: 'read' },
    )
    const [captured, context] = fake.captureException.mock.calls[0]
    expect(captured).toBeInstanceOf(Error)
    expect(captured.message).toBe('permission denied for table tracks')
    expect(captured.message).not.toContain('[object Object]')
    expect(context.extra).toEqual({
      errorCode: '42501',
      errorStatus: 403,
      errorDetails: 'Failing row contains [email]',
      errorHint: 'Check the row-level security policy',
    })
    expect(JSON.stringify(context)).not.toContain('someone@example.com')
    expect(getErrors()[0]).toMatchObject({
      message: 'permission denied for table tracks',
      code: '42501',
      status: 403,
    })
  })
})

describe('scrubSentrySpan (beforeSendSpan, SDK v11 stream)', () => {
  it('strips query strings from span name/data urls', () => {
    const out = scrubSentrySpan({
      name: 'GET https://x.supabase.co/rest/v1/tracks?apikey=secret',
      data: { url: 'https://audio.example/song.mp3?sig=abc', 'http.method': 'GET' },
    })
    expect(out.name).not.toContain('apikey')
    expect(out.data.url).toBe('https://audio.example/song.mp3')
    expect(out.data['http.method']).toBe('GET')
  })
})

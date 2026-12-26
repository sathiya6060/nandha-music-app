// U-03 — signed-audio URL resolution (pure parts + mocked Edge Function).
// config is mocked so the Supabase URL is deterministic and no .env file
// is needed; fetch is stubbed per test. The module is re-imported fresh
// per test (vi.resetModules) so the in-memory signed-URL cache is empty.
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../config.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    config: { ...actual.config, supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: 'test-anon-key' },
  }
})

// Controllable session for the mint: the module under test reads the
// session from the Supabase client (PR #20). Default is signed-in;
// guest tests set it to null. The `mock` prefix is required: vi.mock
// factories are hoisted and may only reference `mock*` variables.
function liveJwt() {
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, sub: 'user-1' })).toString('base64url')
  return `eyJhbGciOiJIUzI1NiJ9.${payload}.test-signature`
}
const mockSession = { value: { access_token: liveJwt(), user: { id: 'user-1' } }, throws: false }
const mockReportCalls = []
const mockApiErrorCalls = []
vi.mock('../monitoring.js', () => ({ reportError: (...a) => mockReportCalls.push(a) }))
vi.mock('../posthog.js', () => ({ captureApiError: (...a) => mockApiErrorCalls.push(a) }))

vi.mock('../supabase.js', () => ({
  supabase: {
    auth: {
      getSession: async () => {
        if (mockSession.throws) throw new Error('session read failed')
        return { data: { session: mockSession.value } }
      },
    },
  },
}))

function setGuest() {
  mockSession.value = null
}

function setSignedIn() {
  mockSession.value = { access_token: liveJwt(), user: { id: 'user-1' } }
}
function jwtWithExp(expSeconds) {
  const payload = Buffer.from(JSON.stringify({ exp: expSeconds, sub: 'user-1' })).toString('base64url')
  return `eyJhbGciOiJIUzI1NiJ9.${payload}.test-signature`
}
function setToken(token) {
  mockSession.value = { access_token: token, user: { id: 'user-1' } }
}

const SIGNED = { id: 't1', audio128: 'vaazhvinil-orumurayenum.mp3', audio320: 'vaazhvinil-orumurayenum.mp3' }
// Seeded path form (audio_128_url / audio_320_url in the DB rows):
// the client must extract the bare file name and treat these as signed.
const MALAIYORAM = { id: 't3', audio128: 'audio/malaiyoram-veesiya-kaatre.mp3', audio320: 'audio/malaiyoram-veesiya-kaatre.mp3' }
const MARAKKA = { id: 't4', audio128: 'audio/marakka-mudiyuma.mp3', audio320: 'audio/marakka-mudiyuma.mp3' }

let signedAudio

beforeEach(async () => {
  vi.doMock('../config.js', async (importOriginal) => { const actual = await importOriginal(); return { ...actual, config: { ...actual.config, supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: 'test-anon-key' } } })
  vi.resetModules()
  mockSession.throws = false
  mockReportCalls.length = 0
  mockApiErrorCalls.length = 0
  setSignedIn()
  signedAudio = await import('../signedAudio.js')
})

function mockFetch(response) {
  const fetchMock = vi.fn(async () => response)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('isSignedTrack', () => {
  it('is true for the signed track file', () => {
    expect(signedAudio.isSignedTrack(SIGNED)).toBe(true)
  })

  it('is true for Malaiyoram and Marakka (seeded audio/ path form)', () => {
    expect(signedAudio.isSignedTrack(MALAIYORAM)).toBe(true)
    expect(signedAudio.isSignedTrack(MARAKKA)).toBe(true)
  })

  it('is true for a brand-new track file with no allowlist entry (C1)', () => {
    const NEW = { id: 't5', audio128: 'audio/a-brand-new-song.mp3', audio320: 'audio/a-brand-new-song.mp3' }
    expect(signedAudio.isSignedTrack(NEW)).toBe(true)
    expect(signedAudio.isSignedTrack({ audio128: 'a-brand-new-song.mp3' })).toBe(true)
  })

  it('is false for local /assets paths and remote http(s) URLs', () => {
    expect(signedAudio.isSignedTrack({ audio128: '/assets/other-song.mp3', audio320: '/assets/other-song.mp3' })).toBe(false)
    expect(signedAudio.isSignedTrack({ audio128: 'https://cdn.example.com/other.mp3' })).toBe(false)
    // The 128 path decides: a local 128 path is not signed even when
    // a 320 file exists (Task 3 — one quality only, the 128 path).
    expect(signedAudio.isSignedTrack({ audio128: '/assets/other.mp3', audio320: 'vaazhvinil-orumurayenum.mp3' })).toBe(false)
  })

  it('is false when the track has no audio path', () => {
    expect(signedAudio.isSignedTrack({})).toBe(false)
    expect(signedAudio.isSignedTrack(null)).toBe(false)
  })

  it('always resolves the 128 path, even when the 320 file differs (Task 3)', () => {
    const track = { id: 't6', audio128: 'song-128.mp3', audio320: 'song-320.mp3' }
    expect(signedAudio.fileNameOf(track)).toBe('song-128.mp3')
  })

  it('falls back to the 320 field only when a track has no 128 path (legacy rows)', () => {
    expect(signedAudio.fileNameOf({ audio320: 'song-320.mp3' })).toBe('song-320.mp3')
    expect(signedAudio.isSignedTrack({ audio320: 'song-320.mp3' })).toBe(true)
  })
})

describe('dropSignedAudioUrl', () => {
  it('does not throw for unknown files', () => {
    expect(() => signedAudio.dropSignedAudioUrl('never-cached.mp3')).not.toThrow()
  })
})

describe('resolvePlayableUrl', () => {
  it('returns null for a null track', async () => {
    await expect(signedAudio.resolvePlayableUrl(null)).resolves.toBeNull()
  })

  it('returns the local path for a local-asset track (no fetch)', async () => {
    const fetchMock = mockFetch()
    const LOCAL = { id: 't2', audio128: '/assets/other-song.mp3', audio320: '/assets/other-song.mp3' }
    await expect(signedAudio.resolvePlayableUrl(LOCAL)).resolves.toBe('/assets/other-song.mp3')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('mints a signed URL for a brand-new track file (no allowlist)', async () => {
    const signedUrl = 'https://nandha-music-audio.t3.tigrisfiles.io/audio/a-brand-new-song.mp3?token=<redacted>'
    const fetchMock = mockFetch({ ok: true, json: async () => ({ url: signedUrl }) })
    const NEW = { id: 't5', audio128: 'audio/a-brand-new-song.mp3', audio320: 'audio/a-brand-new-song.mp3' }
    await expect(signedAudio.resolvePlayableUrl(NEW)).resolves.toBe(signedUrl)
    expect(fetchMock).toHaveBeenCalledOnce()
    const [, opts] = fetchMock.mock.calls[0]
    expect(JSON.parse(opts.body)).toEqual({ action: 'full', track: 'a-brand-new-song.mp3' })
  })

  it('mints a signed URL for the signed track via the Edge Function', async () => {
    const signedUrl = 'https://nandha-music-audio.t3.tigrisfiles.io/audio/vaazhvinil-orumurayenum.mp3?token=abc'
    const fetchMock = mockFetch({ ok: true, json: async () => ({ url: signedUrl }) })
    await expect(signedAudio.resolvePlayableUrl(SIGNED)).resolves.toBe(signedUrl)
    expect(fetchMock).toHaveBeenCalledOnce()
    const [calledUrl, opts] = fetchMock.mock.calls[0]
    expect(calledUrl).toContain('/functions/v1/get-audio-url')
    expect(JSON.parse(opts.body)).toEqual({ action: 'full', track: 'vaazhvinil-orumurayenum.mp3' })
  })

  it('mints a signed URL for Malaiyoram, sending the bare file name', async () => {
    const signedUrl = 'https://nandha-music-audio.t3.tigrisfiles.io/audio/malaiyoram-veesiya-kaatre.mp3?token=abc'
    const fetchMock = mockFetch({ ok: true, json: async () => ({ url: signedUrl }) })
    await expect(signedAudio.resolvePlayableUrl(MALAIYORAM)).resolves.toBe(signedUrl)
    expect(fetchMock).toHaveBeenCalledOnce()
    const [, opts] = fetchMock.mock.calls[0]
    expect(JSON.parse(opts.body)).toEqual({ action: 'full', track: 'malaiyoram-veesiya-kaatre.mp3' })
  })

  it('mints a signed URL for Marakka, sending the bare file name', async () => {
    const signedUrl = 'https://nandha-music-audio.t3.tigrisfiles.io/audio/marakka-mudiyuma.mp3?token=abc'
    const fetchMock = mockFetch({ ok: true, json: async () => ({ url: signedUrl }) })
    await expect(signedAudio.resolvePlayableUrl(MARAKKA)).resolves.toBe(signedUrl)
    expect(fetchMock).toHaveBeenCalledOnce()
    const [, opts] = fetchMock.mock.calls[0]
    expect(JSON.parse(opts.body)).toEqual({ action: 'full', track: 'marakka-mudiyuma.mp3' })
  })

  it('reuses a still-fresh signed URL without a second fetch', async () => {
    const signedUrl = 'https://nandha-music-audio.t3.tigrisfiles.io/audio/x.mp3?token=abc'
    const fetchMock = mockFetch({ ok: true, json: async () => ({ url: signedUrl }) })
    await signedAudio.resolvePlayableUrl(SIGNED)
    await signedAudio.resolvePlayableUrl(SIGNED)
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('reuses a minted URL until 10s before the server expiry, then re-mints (60s expiry)', async () => {
    // The mint returns expiresIn: 60 — reuse for 50s, then re-mint.
    vi.useFakeTimers()
    try {
      const signedUrl = 'https://nandha-music-audio.t3.tigrisfiles.io/audio/x.mp3?token=abc'
      const fetchMock = mockFetch({ ok: true, json: async () => ({ url: signedUrl, expiresIn: 60 }) })
      await signedAudio.resolvePlayableUrl(SIGNED)
      await signedAudio.resolvePlayableUrl(SIGNED)
      expect(fetchMock).toHaveBeenCalledOnce()
      // 49s in: still inside the reuse window (60 - 10 = 50s).
      await vi.advanceTimersByTimeAsync(49_000)
      await signedAudio.resolvePlayableUrl(SIGNED)
      expect(fetchMock).toHaveBeenCalledOnce()
      // 51s in: past the window — a fresh mint is required.
      await vi.advanceTimersByTimeAsync(2_000)
      await signedAudio.resolvePlayableUrl(SIGNED)
      expect(fetchMock).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('falls back to the 60s default when a mint response has no expiresIn', async () => {
    vi.useFakeTimers()
    try {
      const signedUrl = 'https://nandha-music-audio.t3.tigrisfiles.io/audio/x.mp3?token=abc'
      const fetchMock = mockFetch({ ok: true, json: async () => ({ url: signedUrl }) })
      await signedAudio.resolvePlayableUrl(SIGNED)
      await vi.advanceTimersByTimeAsync(51_000)
      await signedAudio.resolvePlayableUrl(SIGNED)
      expect(fetchMock).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('dedupes concurrent mints for the same track (prefetch + click race)', async () => {
    let release
    const fetchMock = vi.fn(() => new Promise((resolve) => {
      release = () => resolve({ ok: true, json: async () => ({ url: 'https://example.test/malai.mp3', expiresIn: 60 }) })
    }))
    vi.stubGlobal('fetch', fetchMock)
    const first = signedAudio.resolvePlayableUrl(MALAIYORAM)
    const second = signedAudio.resolvePlayableUrl(MALAIYORAM)
    await new Promise((r) => setTimeout(r, 0))
    expect(fetchMock).toHaveBeenCalledOnce()
    release()
    await expect(Promise.all([first, second])).resolves.toEqual([
      'https://example.test/malai.mp3',
      'https://example.test/malai.mp3',
    ])
  })

  it('returns null when the Edge Function fails (no dead link for the player)', async () => {
    mockFetch({ ok: false, status: 403, json: async () => ({}) })
    await expect(signedAudio.resolvePlayableUrl(SIGNED)).resolves.toBeNull()
  })

  it('returns null when the fetch itself throws', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down') }))
    await expect(signedAudio.resolvePlayableUrl(SIGNED)).resolves.toBeNull()
  })

  it('a mint that never answers times out instead of hanging forever (28 Nov 2026: the first Play click looked dead for ~10s while the mint was in flight)', async () => {
    // A fetch that never settles + fake timers: the 15s timeout must
    // reject the mint so resolvePlayableUrl returns null and the
    // player can clear its loading state with the notice — instead
    // of spinning forever on a hung Edge Function call.
    vi.useFakeTimers()
    try {
      const fetchMock = vi.fn(() => new Promise(() => {}))
      vi.stubGlobal('fetch', fetchMock)
      const pending = signedAudio.resolvePlayableUrl(SIGNED)
      await vi.advanceTimersByTimeAsync(signedAudio.SIGNED_URL_FETCH_TIMEOUT_MS)
      await expect(pending).resolves.toBeNull()
      // The request carries an AbortSignal so a real hung fetch is
      // actually aborted, not just raced away from.
      expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a stalled response BODY is under the same timeout (no endless spinner)', async () => {
    vi.useFakeTimers()
    try {
      const fetchMock = vi.fn(async () => ({ ok: true, json: () => new Promise(() => {}) }))
      vi.stubGlobal('fetch', fetchMock)
      const pending = signedAudio.resolvePlayableUrl(SIGNED)
      await vi.advanceTimersByTimeAsync(signedAudio.SIGNED_URL_FETCH_TIMEOUT_MS)
      await expect(pending).resolves.toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('resolvePlayableUrl — guest preview (private Tigris)', () => {
  it('a guest gets only a signed preview action, never a full-song mint', async () => {
    setGuest()
    const previewUrl = 'https://nandha-music-audio.t3.tigrisfiles.io/previews/vaazhvinil-orumurayenum-preview.mp3?X-Amz-Signature=test'
    const fetchMock = mockFetch({ ok: true, json: async () => ({ url: previewUrl, expiresIn: 30, provider: 'tigris' }) })
    await expect(signedAudio.resolvePlayableUrl(SIGNED)).resolves.toBe(previewUrl)
    expect(fetchMock).toHaveBeenCalledOnce()
    const [, opts] = fetchMock.mock.calls[0]
    expect(JSON.parse(opts.body)).toEqual({
      action: 'preview',
      track: 'vaazhvinil-orumurayenum.mp3',
    })
    expect(opts.headers.Authorization).toBe('Bearer test-anon-key')
    expect(previewUrl).not.toContain('/audio/vaazhvinil-orumurayenum.mp3')
  })

  it('a guest playing Malaiyoram requests its preview only', async () => {
    setGuest()
    const previewUrl = 'https://nandha-music-audio.t3.tigrisfiles.io/previews/malaiyoram-veesiya-kaatre-preview.mp3?X-Amz-Signature=test'
    const fetchMock = mockFetch({ ok: true, json: async () => ({ url: previewUrl, expiresIn: 30 }) })
    await expect(signedAudio.resolvePlayableUrl(MALAIYORAM)).resolves.toBe(previewUrl)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).action).toBe('preview')
  })

  it('a guest playing a local-asset track still plays it directly, with no fetch', async () => {
    setGuest()
    const fetchMock = mockFetch()
    const LOCAL = { id: 't2', audio128: '/assets/other-song.mp3', audio320: '/assets/other-song.mp3' }
    await expect(signedAudio.resolvePlayableUrl(LOCAL)).resolves.toBe('/assets/other-song.mp3')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('a signed-in mint sends the user JWT, not the anon key', async () => {
    const signedUrl = 'https://nandha-music-audio.t3.tigrisfiles.io/audio/vaazhvinil-orumurayenum.mp3?X-Amz-Signature=test'
    const fetchMock = mockFetch({ ok: true, json: async () => ({ url: signedUrl }) })
    await expect(signedAudio.resolvePlayableUrl(SIGNED)).resolves.toBe(signedUrl)
    const [, opts] = fetchMock.mock.calls[0]
    expect(opts.headers.Authorization).toMatch(/^Bearer eyJ/)
    expect(opts.headers.Authorization).not.toContain('test-anon-key')
  })

  it('does not expose a permanent/public preview URL builder', () => {
    expect(signedAudio.previewUrl).toBeUndefined()
    expect(signedAudio.previewFileNameOf).toBeUndefined()
  })
})

describe('fast play prefetch (v1.2.25 regression)', () => {
  it('prefetch warms cache so click resolve makes no second mint fetch', async () => {
    setGuest()
    const fetchMock = mockFetch({ ok: true, json: async () => ({ url: 'https://signed.example/preview.mp3', expiresIn: 30 }) })
    await signedAudio.prefetchPlayableUrl(SIGNED)
    const started = Date.now()
    const url = await signedAudio.resolvePlayableUrl(SIGNED)
    expect(url).toBe('https://signed.example/preview.mp3')
    expect(Date.now() - started).toBeLessThan(50)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('prefetch warms the full-song mint for signed-in users while online (16 Dec 2026 >10s Song of the Day)', async () => {
    const fetchMock = mockFetch({ ok: true, json: async () => ({ url: 'https://signed.example/full.mp3', expiresIn: 60 }) })
    await signedAudio.prefetchPlayableUrl(SIGNED)
    const url = await signedAudio.resolvePlayableUrl(SIGNED)
    expect(url).toBe('https://signed.example/full.mp3')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('prefetch never speculatively mints while offline (seeded-token 401 console guard)', async () => {
    const fetchMock = mockFetch({ ok: true, json: async () => ({ url: 'https://signed.example/full.mp3' }) })
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    try {
      await expect(signedAudio.prefetchPlayableUrl(SIGNED)).resolves.toBeNull()
      expect(fetchMock).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    }
  })
})

describe('resolvePlayableUrl — no Supabase configured', () => {
  it('falls back to the local silent mp3 for the signed track instead of an empty src', async () => {
    // No Supabase configured: config.supabaseUrl is '' so
    // getSignedAudioUrl throws 'supabase_not_configured'. The signed
    // file name is also the local 1s silent mp3 — the player must get
    // that path, not null (null leaves the <audio> with no src and
    // playback silently dead).
    vi.resetModules()
    vi.doMock('../config.js', async (importOriginal) => {
      const actual = await importOriginal()
      return {
        ...actual,
        config: { ...actual.config, supabaseUrl: '', supabaseAnonKey: '' },
      }
    })
    const unconfiguredSignedAudio = await import('../signedAudio.js')
    const fetchMock = mockFetch()
    const localTrack = { id: 't1', audio128: '/assets/vaazhvinil-orumurayenum.mp3', audio320: '/assets/vaazhvinil-orumurayenum.mp3' }
    await expect(unconfiguredSignedAudio.resolvePlayableUrl(localTrack)).resolves.toBe('/assets/vaazhvinil-orumurayenum.mp3')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})


describe('signedAudio boundaries (Stryker weak-gate fix, 22 Dec 2026)', () => {
  it('fileNameOf / isSignedTrack exact edges', () => {
    expect(signedAudio.fileNameOf(null)).toBe('')
    expect(signedAudio.fileNameOf({})).toBe('')
    expect(signedAudio.fileNameOf({ audio128: '' })).toBe('')
    expect(signedAudio.fileNameOf({ audio128: 'audio/' })).toBe('audio')
    expect(signedAudio.fileNameOf({ audio128: '/a/b/c.mp3' })).toBe('c.mp3')
    expect(signedAudio.isSignedTrack({ audio128: 123 })).toBe(false)
    expect(signedAudio.isSignedTrack({ audio128: true })).toBe(false)
    expect(signedAudio.isSignedTrack({ audio128: {} })).toBe(false)
    expect(signedAudio.isSignedTrack({ audio128: 'HTTP://cdn.example.com/x.mp3' })).toBe(false)
    expect(signedAudio.isSignedTrack({ audio128: 'HtTpS://cdn.example.com/x.mp3' })).toBe(false)
    expect(signedAudio.isSignedTrack({ audio128: 'http:/x.mp3' })).toBe(true)
    expect(signedAudio.isSignedTrack({ audio128: 'ftp://cdn.example.com/x.mp3' })).toBe(true)
  })

  it('prefetch JWT live window: exp must be > now+60s and < now+2h, exact boundaries rejected', async () => {
    const nowMs = 1_800_000_000_000
    const nowSec = nowMs / 1000
    vi.spyOn(Date, 'now').mockReturnValue(nowMs)
    try {
      const cases = [
        [nowSec - 1, false], [nowSec + 59, false], [nowSec + 60, false],
        [nowSec + 61, true], [nowSec + 3600, true],
        [nowSec + 7199, true], [nowSec + 7200, false], [nowSec + 7201, false],
        [nowSec + 86400, false],
      ]
      let n = 0
      for (const [exp, live] of cases) {
        n += 1
        setToken(jwtWithExp(exp))
        const fetchMock = mockFetch({ ok: true, json: async () => ({ url: `https://signed.example/${n}.mp3`, expiresIn: 60 }) })
        const track = { id: `jwt${n}`, audio128: `audio/jwt-${n}.mp3` }
        const out = await signedAudio.prefetchPlayableUrl(track)
        if (live) {
          expect(out).toBe(`https://signed.example/${n}.mp3`)
          expect(fetchMock).toHaveBeenCalledOnce()
        } else {
          expect(out).toBeNull()
          expect(fetchMock).not.toHaveBeenCalled()
        }
      }
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('prefetch rejects malformed / non-finite-exp JWTs without minting', async () => {
    const bad = [
      'only.two', 'a.b.c.d', 'not-a-jwt',
      `h.${Buffer.from('not json').toString('base64url')}.s`,
      jwtWithExp(undefined), jwtWithExp(null), jwtWithExp('9999999999'),
      jwtWithExp(Number.NaN),
    ]
    let n = 0
    for (const token of bad) {
      n += 1
      setToken(token)
      const fetchMock = mockFetch({ ok: true, json: async () => ({ url: 'https://signed.example/x.mp3' }) })
      await expect(signedAudio.prefetchPlayableUrl({ audio128: `audio/bad-${n}.mp3` })).resolves.toBeNull()
      expect(fetchMock).not.toHaveBeenCalled()
    }
  })

  it('guest prefetch still mints preview, even offline (offline guard is signed-in only)', async () => {
    setGuest()
    const fetchMock = mockFetch({ ok: true, json: async () => ({ url: 'https://signed.example/p.mp3', expiresIn: 30 }) })
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    try {
      await expect(signedAudio.prefetchPlayableUrl(SIGNED)).resolves.toBe('https://signed.example/p.mp3')
      expect(fetchMock).toHaveBeenCalledOnce()
      expect(JSON.parse(fetchMock.mock.calls[0][1].body).action).toBe('preview')
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    }
  })

  it('prefetch null / local track never mints', async () => {
    const fetchMock = mockFetch({ ok: true, json: async () => ({ url: 'https://signed.example/x.mp3' }) })
    await expect(signedAudio.prefetchPlayableUrl(null)).resolves.toBeNull()
    await expect(signedAudio.prefetchPlayableUrl({ audio128: '/assets/x.mp3' })).resolves.toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('session read failure falls back to guest preview mint', async () => {
    mockSession.throws = true
    const fetchMock = mockFetch({ ok: true, json: async () => ({ url: 'https://signed.example/p.mp3', expiresIn: 30 }) })
    await expect(signedAudio.resolvePlayableUrl(SIGNED)).resolves.toBe('https://signed.example/p.mp3')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).action).toBe('preview')
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer test-anon-key')
  })

  it('mint request shape is exact POST + JSON + apikey', async () => {
    const fetchMock = mockFetch({ ok: true, json: async () => ({ url: 'https://signed.example/x.mp3' }) })
    await signedAudio.resolvePlayableUrl(SIGNED)
    const [url, opts] = fetchMock.mock.calls[0]
    expect(url).toBe('https://example.supabase.co/functions/v1/get-audio-url')
    expect(opts.method).toBe('POST')
    expect(opts.headers['Content-Type']).toBe('application/json')
    expect(opts.headers.apikey).toBe('test-anon-key')
  })

  it('empty mint payloads resolve null (no dead link)', async () => {
    for (const data of [{}, { url: '' }, { url: null }, null]) {
      signedAudio.dropAllSignedAudioUrls()
      mockFetch({ ok: true, json: async () => data })
      await expect(signedAudio.resolvePlayableUrl(SIGNED)).resolves.toBeNull()
    }
  })

  it('mint failure reports exact api_error + op for full and preview', async () => {
    mockFetch({ ok: false, status: 403, json: async () => ({}) })
    await expect(signedAudio.resolvePlayableUrl(SIGNED)).resolves.toBeNull()
    expect(mockApiErrorCalls).toEqual([['get-audio-url', 403, 'full']])
    expect(mockReportCalls).toHaveLength(1)
    expect(mockReportCalls[0][1]).toEqual({ source: 'signedAudio', table: 'storage', op: 'signed_url_mint' })

    mockReportCalls.length = 0
    mockApiErrorCalls.length = 0
    setGuest()
    signedAudio.dropAllSignedAudioUrls()
    mockFetch({ ok: false, status: 401, json: async () => ({}) })
    await expect(signedAudio.resolvePlayableUrl(SIGNED)).resolves.toBeNull()
    expect(mockApiErrorCalls).toEqual([['get-audio-url', 401, 'preview']])
    expect(mockReportCalls[0][1].op).toBe('preview_url_mint')
  })

  it('reuse cutoff exact: at expiresAt-10s the URL is re-minted, 1ms before it is reused', async () => {
    vi.useFakeTimers()
    try {
      const fetchMock = mockFetch({ ok: true, json: async () => ({ url: 'https://signed.example/x.mp3', expiresIn: 60 }) })
      await signedAudio.resolvePlayableUrl(SIGNED)
      await vi.advanceTimersByTimeAsync(49_999)
      await signedAudio.resolvePlayableUrl(SIGNED)
      expect(fetchMock).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(1)
      await signedAudio.resolvePlayableUrl(SIGNED)
      expect(fetchMock).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('preview fallback TTL is 30s (reuse 20s), full fallback is 60s', async () => {
    vi.useFakeTimers()
    try {
      setGuest()
      const fetchMock = mockFetch({ ok: true, json: async () => ({ url: 'https://signed.example/p.mp3' }) })
      await signedAudio.resolvePlayableUrl(SIGNED)
      await vi.advanceTimersByTimeAsync(19_999)
      await signedAudio.resolvePlayableUrl(SIGNED)
      expect(fetchMock).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(1)
      await signedAudio.resolvePlayableUrl(SIGNED)
      expect(fetchMock).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('non-positive / non-finite / string expiresIn falls back to default TTL', async () => {
    for (const expiresIn of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, '60', null]) {
      signedAudio.dropAllSignedAudioUrls()
      vi.useFakeTimers()
      try {
        const fetchMock = mockFetch({ ok: true, json: async () => ({ url: 'https://signed.example/x.mp3', expiresIn }) })
        await signedAudio.resolvePlayableUrl(SIGNED)
        await vi.advanceTimersByTimeAsync(49_999)
        await signedAudio.resolvePlayableUrl(SIGNED)
        expect(fetchMock).toHaveBeenCalledOnce()
        await vi.advanceTimersByTimeAsync(1)
        await signedAudio.resolvePlayableUrl(SIGNED)
        expect(fetchMock).toHaveBeenCalledTimes(2)
      } finally {
        vi.useRealTimers()
      }
    }
  })

  it('dropSignedAudioUrl and dropAll force a fresh mint', async () => {
    const fetchMock = mockFetch({ ok: true, json: async () => ({ url: 'https://signed.example/x.mp3', expiresIn: 60 }) })
    await signedAudio.resolvePlayableUrl(SIGNED)
    signedAudio.dropSignedAudioUrl('vaazhvinil-orumurayenum.mp3')
    await signedAudio.resolvePlayableUrl(SIGNED)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    signedAudio.dropAllSignedAudioUrls()
    await signedAudio.resolvePlayableUrl(SIGNED)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('a mint in flight at sign-out (dropAll) is discarded as stale, never cached', async () => {
    let release
    const fetchMock = vi.fn(() => new Promise((resolve) => {
      release = () => resolve({ ok: true, json: async () => ({ url: 'https://signed.example/stale.mp3', expiresIn: 60 }) })
    }))
    vi.stubGlobal('fetch', fetchMock)
    const pending = signedAudio.resolvePlayableUrl(SIGNED)
    await new Promise((r) => setTimeout(r, 0))
    signedAudio.dropAllSignedAudioUrls()
    release()
    await expect(pending).resolves.toBeNull()
    const fetch2 = mockFetch({ ok: true, json: async () => ({ url: 'https://signed.example/fresh.mp3', expiresIn: 60 }) })
    await expect(signedAudio.resolvePlayableUrl(SIGNED)).resolves.toBe('https://signed.example/fresh.mp3')
    expect(fetch2).toHaveBeenCalledOnce()
  })

  it('unconfigured Supabase: signed track falls back to local path, no fetch', async () => {
    vi.resetModules()
    vi.doMock('../config.js', async (importOriginal) => {
      const actual = await importOriginal()
      return { ...actual, config: { ...actual.config, supabaseUrl: '', supabaseAnonKey: '' } }
    })
    const mod = await import('../signedAudio.js')
    const fetchMock = mockFetch()
    await expect(mod.resolvePlayableUrl(SIGNED)).resolves.toBe('vaazhvinil-orumurayenum.mp3')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('signedAudio error exactness (Stryker full-list, 22 Dec 2026)', () => {
  it('mint failure error message + status are exact', async () => {
    mockFetch({ ok: false, status: 403, json: async () => ({}) })
    await expect(signedAudio.resolvePlayableUrl(SIGNED)).resolves.toBeNull()
    expect(mockReportCalls[0][0].message).toBe('signed_url_failed_403')
    expect(mockReportCalls[0][0].status).toBe(403)
  })

  it('empty mint error message is exact', async () => {
    mockFetch({ ok: true, json: async () => ({}) })
    await expect(signedAudio.resolvePlayableUrl(SIGNED)).resolves.toBeNull()
    expect(mockReportCalls[0][0].message).toBe('signed_url_empty')
  })

  it('stalled mint times out, aborts fetch, reports signed_url_timeout', async () => {
    vi.useFakeTimers()
    try {
      let signal
      vi.stubGlobal('fetch', vi.fn((url, opts) => {
        signal = opts.signal
        return new Promise(() => {})
      }))
      const pending = signedAudio.resolvePlayableUrl(SIGNED)
      await vi.advanceTimersByTimeAsync(60_000)
      await expect(pending).resolves.toBeNull()
      expect(signal.aborted).toBe(true)
      expect(mockReportCalls[0][0].message).toBe('signed_url_timeout')
    } finally {
      vi.useRealTimers()
    }
  })

  it('isSignedTrack: bare https without slashes is signed, protocol-relative is not', () => {
    expect(signedAudio.isSignedTrack({ audio128: 'https:x.mp3' })).toBe(true)
    expect(signedAudio.isSignedTrack({ audio128: '//cdn.example.com/x.mp3' })).toBe(false)
    expect(signedAudio.fileNameOf({ audio128: '///' })).toBe('')
  })
})

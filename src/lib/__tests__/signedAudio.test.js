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
const mockSession = { value: { access_token: liveJwt(), user: { id: 'user-1' } } }

vi.mock('../supabase.js', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: mockSession.value } }),
    },
  },
}))

function setGuest() {
  mockSession.value = null
}

function setSignedIn() {
  mockSession.value = { access_token: liveJwt(), user: { id: 'user-1' } }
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


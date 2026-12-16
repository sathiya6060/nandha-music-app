// fetchWithTimeout regression test (PR #18, 28 Nov 2026).
//
// Every Supabase call went through the default fetch, which has NO
// timeout — on a stalled mobile network a REST request never settled,
// React Query never left isLoading, and every page stayed on
// skeletons forever (harness repro: 40s+, no content, no error).
// fetchWithTimeout bounds every call at 10s. These tests fail on a
// plain fetch (no timeout) and pass on the bounded one.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fetchWithTimeout, SUPABASE_FETCH_TIMEOUT_MS, classifySupabaseService, shouldCaptureApiError } from '../supabase.js'

// A fetch that never answers unless its signal aborts — the stalled
// mobile network, in miniature.
function hangingFetch(_url, { signal } = {}) {
  return new Promise((_resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('The operation was aborted.', 'AbortError'))
      return
    }
    signal?.addEventListener(
      'abort',
      () => reject(new DOMException('The operation was aborted.', 'AbortError')),
      { once: true },
    )
  })
}

describe('fetchWithTimeout', () => {
  let origFetch

  beforeEach(() => {
    origFetch = globalThis.fetch
  })

  afterEach(() => {
    globalThis.fetch = origFetch
    vi.useRealTimers()
  })

  it('rejects a hung fetch after 10s instead of waiting forever', async () => {
    expect(SUPABASE_FETCH_TIMEOUT_MS).toBe(10_000)
    vi.useFakeTimers()
    globalThis.fetch = vi.fn(hangingFetch)
    const p = fetchWithTimeout('https://example.supabase.co/rest/v1/tracks')
    let settled = false
    p.then(
      () => { settled = true },
      () => { settled = true },
    )
    // Still pending just before the timeout …
    await vi.advanceTimersByTimeAsync(9_999)
    expect(settled).toBe(false)
    // … then the timeout fires and the fetch rejects.
    const assertion = expect(p).rejects.toMatchObject({ name: 'AbortError' })
    await vi.advanceTimersByTimeAsync(1)
    await assertion
    expect(settled).toBe(true)
  })

  it('resolves a fast fetch with its response', async () => {
    const res = { ok: true, status: 200 }
    globalThis.fetch = vi.fn(async () => res)
    await expect(
      fetchWithTimeout('https://example.supabase.co/rest/v1/tracks'),
    ).resolves.toBe(res)
  })

  it('aborts at once when the incoming signal is already aborted', async () => {
    globalThis.fetch = vi.fn(hangingFetch)
    const controller = new AbortController()
    controller.abort()
    await expect(
      fetchWithTimeout('https://example.supabase.co/rest/v1/tracks', {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(globalThis.fetch).toHaveBeenCalled()
  })

  it('forwards an incoming abort to the underlying fetch', async () => {
    vi.useFakeTimers()
    globalThis.fetch = vi.fn(hangingFetch)
    const controller = new AbortController()
    const p = fetchWithTimeout('https://example.supabase.co/rest/v1/tracks', {
      signal: controller.signal,
    })
    const assertion = expect(p).rejects.toMatchObject({ name: 'AbortError' })
    await vi.advanceTimersByTimeAsync(100)
    controller.abort()
    await assertion
  })
})

describe('API monitoring classifier (16 Dec 2026 — oru API kuda miss aga kudathu)', () => {
  it('classifies database/auth/storage, excludes Edge Functions (caller-owned)', () => {
    expect(classifySupabaseService('https://x.supabase.co/rest/v1/tracks')).toBe('supabase-database')
    expect(classifySupabaseService('https://x.supabase.co/auth/v1/token')).toBe('supabase-auth')
    expect(classifySupabaseService('https://x.supabase.co/storage/v1/object/covers/a.webp')).toBe('supabase-storage')
    expect(classifySupabaseService('https://x.supabase.co/functions/v1/redis-cache')).toBeNull()
  })
  it('captures failures, skips expected auth user errors', () => {
    expect(shouldCaptureApiError('supabase-database', 500)).toBe(true)
    expect(shouldCaptureApiError('supabase-storage', 403)).toBe(true)
    expect(shouldCaptureApiError('supabase-auth', 400)).toBe(false) // wrong password
    expect(shouldCaptureApiError('supabase-auth', 429)).toBe(true)
    expect(shouldCaptureApiError('supabase-auth', 503)).toBe(true)
    expect(shouldCaptureApiError('supabase-database', null)).toBe(true) // network
    expect(shouldCaptureApiError('supabase-database', 200)).toBe(false)
    expect(shouldCaptureApiError(null, 500)).toBe(false)
  })
})

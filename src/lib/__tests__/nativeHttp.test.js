import { describe, it, expect, vi, afterEach } from 'vitest'
vi.mock('@capacitor/core', () => ({ CapacitorHttp: { post: vi.fn(async () => ({ status: 200, data: { url: 'native' } })) } }))
import { postJson } from '../nativeHttp.js'

// Regression (11 Dec 2026 APK): WebView origin https://localhost is not
// in the Edge CORS allowlist, so the signed-audio mint was blocked and
// no song played. Native must use CapacitorHttp; web keeps fetch.
afterEach(() => { delete globalThis.window; vi.restoreAllMocks() })

describe('postJson transport', () => {
  it('web: uses fetch and parses JSON', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, json: async () => ({ url: 'x' }) })))
    await expect(postJson('https://e.test/f', {}, { a: 1 })).resolves.toEqual({ status: 200, data: { url: 'x' } })
    expect(fetch).toHaveBeenCalledOnce()
  })
  it('native: does NOT use fetch (CORS-blocked in WebView)', async () => {
    globalThis.window = { Capacitor: { isNativePlatform: () => true } }; globalThis.window.Capacitor = { isNativePlatform: () => true }
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('cors') }))
    await expect(postJson('https://e.test/f', {}, {})).resolves.toEqual({ status: 200, data: { url: 'native' } })
    expect(fetch).not.toHaveBeenCalled()
  })
})

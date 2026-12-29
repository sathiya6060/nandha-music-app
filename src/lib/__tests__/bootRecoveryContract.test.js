import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

function bootScript() {
  const html = read('index.html'); const marker = html.indexOf('nandha-boot-recovery'); const open = html.lastIndexOf('<script>', marker); const close = html.indexOf('</' + 'script>', marker)
  expect(open).toBeGreaterThanOrEqual(0); expect(close).toBeGreaterThan(open)
  return html.slice(open + 8, close)
}

async function runBootGuard({ alreadyRecovered = false, mounted = false, cssReady = '1' } = {}) {
  const timers = []
  const storage = new Map(alreadyRecovered ? [[mounted ? 'nandha-css-recovery' : 'nandha-boot-recovery', '1']] : [])
  const deletedCaches = []
  const unregister = vi.fn(async () => true)
  const reload = vi.fn()
  const appended = []
  const rootEl = {
    hasChildNodes: () => mounted,
    appendChild: (node) => appended.push(node),
  }
  const document = {
    readyState: 'complete',
    documentElement: {},
    getElementById: () => rootEl,
    createElement: () => ({
      children: [],
      appendChild(child) { this.children.push(child) },
      addEventListener: vi.fn(),
    }),
    addEventListener: vi.fn(),
  }
  const context = {
    document,
    window: {
      location: { reload },
      getComputedStyle: () => ({
        getPropertyValue: (name) => (name === '--nandha-css-ready' ? cssReady : ''),
      }),
      sessionStorage: {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
      },
    },
    navigator: {
      serviceWorker: { getRegistrations: async () => [{ unregister }] },
    },
    caches: {
      keys: async () => [
        'nandha-shell-v2',
        'nandha-api-v2',
        'nandha-audio-v2',
        'nandha-covers-v2',
        'nandha-fonts-v2',
      ],
      delete: async (name) => { deletedCaches.push(name); return true },
    },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length },
    clearTimeout: vi.fn(),
    Promise,
  }
  context.window.navigator = context.navigator
  context.window.caches = context.caches
  vm.runInNewContext(bootScript(), context)
  expect(timers).toHaveLength(1)
  await timers[0].fn()
  for (let i = 0; i < 10; i += 1) await Promise.resolve()
  return { appended, deletedCaches, reload, storage, unregister }
}

function loadServiceWorker({ cached, fetchImpl }) {
  const handlers = {}
  const timers = []
  const cache = {
    match: vi.fn(async () => cached),
    put: vi.fn(async () => {}),
    delete: vi.fn(async () => true),
    keys: vi.fn(async () => []),
    addAll: vi.fn(async () => {}),
  }
  const self = {
    location: { origin: 'https://nandhamusic.pages.dev' },
    addEventListener: (name, fn) => { handlers[name] = fn },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(), matchAll: vi.fn(async () => []) },
  }
  const context = {
    self,
    caches: {
      open: vi.fn(async () => cache),
      keys: vi.fn(async () => []),
      delete: vi.fn(async () => true),
    },
    fetch: fetchImpl,
    URL,
    Headers,
    Request,
    Response,
    AbortController,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length },
    clearTimeout: vi.fn(),
    console,
  }
  vm.runInNewContext(read('public/sw.js'), context)
  return { cache, handlers, timers }
}

async function dispatchFetch(handlers, request) {
  let responsePromise
  handlers.fetch({
    request,
    respondWith: (promise) => { responsePromise = promise },
  })
  return responsePromise
}

const sentinelCss = () => new Response(':root{--nandha-css-ready:1}', {
  headers: { 'content-type': 'text/css' },
})

async function dispatchCss(cached, fetchImpl, path = '/assets/index-abc.css') {
  const { cache, handlers } = loadServiceWorker({ cached, fetchImpl })
  const request = new Request(`https://nandhamusic.pages.dev${path}`)
  Object.defineProperty(request, 'destination', { value: 'style' })
  const response = await dispatchFetch(handlers, request)
  return { cache, response }
}

describe('permanent boot recovery gate', () => {
  it('self-recovers once from a stale service-worker cache without deleting pinned audio', async () => {
    const result = await runBootGuard()
    expect(result.unregister).toHaveBeenCalledTimes(1)
    expect(result.deletedCaches).toEqual(expect.arrayContaining([
      'nandha-shell-v2',
      'nandha-api-v2',
      'nandha-covers-v2',
      'nandha-fonts-v2',
    ]))
    expect(result.deletedCaches).not.toContain('nandha-audio-v2')
    expect(result.storage.get('nandha-boot-recovery')).toBe('1')
    expect(result.reload).toHaveBeenCalledTimes(1)
  })

  it('does not loop if recovery already ran', async () => {
    const result = await runBootGuard({ alreadyRecovered: true })
    expect(result.reload).not.toHaveBeenCalled()
    expect(result.appended).toHaveLength(1)
  })

  it('rejects a corrupt cached JavaScript response and fetches a fresh bundle', async () => {
    const cached = new Response('<html>stale</html>', {
      headers: { 'content-type': 'text/html' },
    })
    const fetchImpl = vi.fn(async () => new Response('fresh-js', {
      headers: { 'content-type': 'text/javascript' },
    }))
    const { cache, handlers } = loadServiceWorker({ cached, fetchImpl })
    const request = new Request('https://nandhamusic.pages.dev/assets/index-abc.js')
    Object.defineProperty(request, 'destination', { value: 'script' })
    const response = await dispatchFetch(handlers, request)
    expect(await response.text()).toBe('fresh-js')
    expect(cache.delete).toHaveBeenCalled()
    expect(fetchImpl).toHaveBeenCalled()
  })

  it('bounds a stalled asset fetch with a timeout', async () => {
    const fetchImpl = vi.fn((request, init) => new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
    }))
    const { handlers, timers } = loadServiceWorker({ cached: undefined, fetchImpl })
    const request = new Request('https://nandhamusic.pages.dev/assets/index-abc.js')
    Object.defineProperty(request, 'destination', { value: 'script' })
    const responsePromise = dispatchFetch(handlers, request)
    for (let i = 0; i < 10; i += 1) await Promise.resolve()
    expect(timers.some(({ ms }) => ms > 0 && ms <= 8000)).toBe(true)
    timers.forEach(({ fn }) => fn())
    await expect(responsePromise).rejects.toThrow()
  })

  it('self-recovers once when React mounted but CSS did not apply (unstyled phone)', async () => {
    const result = await runBootGuard({ mounted: true, cssReady: '' })
    expect(result.unregister).toHaveBeenCalledTimes(1)
    expect(result.deletedCaches).not.toContain('nandha-audio-v2')
    expect(result.storage.get('nandha-css-recovery')).toBe('1')
    expect(result.reload).toHaveBeenCalledTimes(1)
    expect(result.appended).toHaveLength(0)
  })

  it('does not recover when CSS sentinel is present', async () => {
    const result = await runBootGuard({ mounted: true, cssReady: '1' })
    expect(result.reload).not.toHaveBeenCalled()
    expect(result.unregister).not.toHaveBeenCalled()
  })

  it('does not loop or cover the app if CSS recovery already ran', async () => {
    const result = await runBootGuard({ mounted: true, cssReady: '', alreadyRecovered: true })
    expect(result.reload).not.toHaveBeenCalled()
    expect(result.appended).toHaveLength(0)
  })

  it('rejects empty cached CSS and fetches fresh sentinel CSS', async () => {
    const cached = new Response('', { headers: { 'content-type': 'text/css' } })
    const { cache, response } = await dispatchCss(cached, vi.fn(async () => sentinelCss()))
    expect(await response.text()).toContain('--nandha-css-ready')
    expect(cache.delete).toHaveBeenCalled()
  })

  it('rejects sentinel-less cached entry CSS (truncated/stale body)', async () => {
    const cached = new Response('body{margin:0}', { headers: { 'content-type': 'text/css' } })
    const { cache, response } = await dispatchCss(cached, vi.fn(async () => sentinelCss()))
    expect(await response.text()).toContain('--nandha-css-ready')
    expect(cache.delete).toHaveBeenCalled()
  })

  it('accepts valid sentinel-less lazy Admin CSS chunks', async () => {
    for (const path of [
      '/assets/AdminLayout-abc.css',
      '/assets/dashboard-abc.css',
      '/assets/lists-abc.css',
      '/assets/TrackEditor-abc.css',
    ]) {
      const fetchImpl = vi.fn(async () => new Response('.admin{color:red}', {
        headers: { 'content-type': 'text/css' },
      }))
      const { response } = await dispatchCss(undefined, fetchImpl, path)
      expect(await response.text()).toContain('.admin')
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    }
  })

  it('still rejects empty lazy CSS and retries once', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response('', { headers: { 'content-type': 'text/css' } }))
      .mockResolvedValueOnce(new Response('.admin{color:red}', {
        headers: { 'content-type': 'text/css' },
      }))
    const { response } = await dispatchCss(undefined, fetchImpl, '/assets/dashboard-abc.css')
    expect(await response.text()).toContain('.admin')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('retries once bypassing cache when network CSS body is invalid', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response('', { headers: { 'content-type': 'text/css' } }))
      .mockResolvedValueOnce(sentinelCss())
    const { response } = await dispatchCss(undefined, fetchImpl)
    expect(await response.text()).toContain('--nandha-css-ready')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(fetchImpl.mock.calls[1][0].cache).toBe('reload')
  })

  it('never intercepts cross-origin Supabase covers (broken in-page, direct OK)', async () => {
    // 21 Dec 2026: 3 live-host (qldhyz) covers broken in-page, direct
    // load 200. Root cause: isApiRequest matched every supabase.co
    // URL, so covers took the API branch (5s abort) before the cover
    // branch. Worker must not respondWith cross-origin images at all.
    const fetchImpl = vi.fn(async () => new Response('img', {
      headers: { 'content-type': 'image/jpeg' },
    }))
    const { handlers } = loadServiceWorker({ cached: undefined, fetchImpl })
    for (const url of [
      'https://qldhyzgpxuzpsymongvf.supabase.co/storage/v1/object/public/covers/marakka-mudiyuma-cover-800.jpg',
      'https://qldhyzgpxuzpsymongvf.supabase.co/storage/v1/object/public/covers/malaiyoram-veesiya-kaatre-cover-800.jpg',
      'https://qldhyzgpxuzpsymongvf.supabase.co/storage/v1/object/public/covers/covers/vaazhvinil-orumurayenum-1795860725160.webp',
    ]) {
      const request = new Request(url)
      Object.defineProperty(request, 'destination', { value: 'image' })
      const response = await dispatchFetch(handlers, request)
      expect(response, url).toBeUndefined()
    }
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('still routes Supabase REST/auth through the API branch', async () => {
    const fetchImpl = vi.fn(async () => new Response('[]', {
      headers: { 'content-type': 'application/json' },
    }))
    const { handlers } = loadServiceWorker({ cached: undefined, fetchImpl })
    const request = new Request('https://qldhyzgpxuzpsymongvf.supabase.co/rest/v1/tracks?select=id')
    const response = await dispatchFetch(handlers, request)
    expect(response).toBeDefined()
    expect(await response.text()).toBe('[]')
    expect(fetchImpl).toHaveBeenCalled()
  })

  it('still cache-serves same-origin covers', async () => {
    const cached = new Response('img', { headers: { 'content-type': 'image/webp' } })
    const fetchImpl = vi.fn(async () => new Response('net', {
      headers: { 'content-type': 'image/webp' },
    }))
    const { handlers } = loadServiceWorker({ cached, fetchImpl })
    const request = new Request('https://nandhamusic.pages.dev/assets/vaazhvinil-cover-800.webp')
    Object.defineProperty(request, 'destination', { value: 'image' })
    const response = await dispatchFetch(handlers, request)
    expect(await response.text()).toBe('img')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('shell caches are v7 so poisoned v6 entries are dropped on activate', () => {
    const sw = read('public/sw.js')
    expect(sw).toContain('nandha-shell-v7')
    expect(sw).not.toContain('nandha-shell-v6')
    expect(read('src/styles/theme.css')).toContain('--nandha-css-ready: 1')
  })
})

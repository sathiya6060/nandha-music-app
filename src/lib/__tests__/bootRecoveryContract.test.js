import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

function bootScript() {
  const scripts = [...read('index.html').matchAll(/<script>([\s\S]*?)<\/script>/g)]
  expect(scripts).toHaveLength(1)
  return scripts[0][1]
}

async function runBootGuard({ alreadyRecovered = false } = {}) {
  const timers = []
  const storage = new Map(alreadyRecovered ? [['nandha-boot-recovery', '1']] : [])
  const deletedCaches = []
  const unregister = vi.fn(async () => true)
  const reload = vi.fn()
  const appended = []
  const rootEl = {
    hasChildNodes: () => false,
    appendChild: (node) => appended.push(node),
  }
  const document = {
    readyState: 'complete',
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
})

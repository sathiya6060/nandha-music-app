import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const assetsDir = join(process.cwd(), 'dist', 'assets')
const cssFiles = readdirSync(assetsDir).filter((name) => name.endsWith('.css')).sort()
if (cssFiles.length === 0) throw new Error('No built CSS assets found')

const handlers = {}
const cache = {
  match: async () => undefined,
  put: async () => {},
  delete: async () => true,
  keys: async () => [],
  addAll: async () => {},
}
let currentBody = ''
const context = {
  self: {
    location: { origin: 'https://nandhamusic.pages.dev' },
    addEventListener: (name, fn) => { handlers[name] = fn },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  },
  caches: {
    open: async () => cache,
    keys: async () => [],
    delete: async () => true,
    match: async () => undefined,
  },
  fetch: async () => new Response(currentBody, {
    headers: { 'content-type': 'text/css' },
  }),
  URL,
  Headers,
  Request,
  Response,
  AbortController,
  setTimeout,
  clearTimeout,
  console,
}
vm.runInNewContext(readFileSync(join(process.cwd(), 'public', 'sw.js'), 'utf8'), context)

for (const file of cssFiles) {
  currentBody = readFileSync(join(assetsDir, file), 'utf8')
  const request = new Request(`https://nandhamusic.pages.dev/assets/${file}`)
  Object.defineProperty(request, 'destination', { value: 'style' })
  let responsePromise
  handlers.fetch({
    request,
    respondWith: (promise) => { responsePromise = promise },
  })
  const response = await responsePromise
  const body = await response.text()
  if (!response.ok || body !== currentBody) {
    throw new Error(`Service worker rejected built CSS asset ${file}`)
  }
}
console.log(`built CSS service-worker contract: ${cssFiles.length} assets OK`)

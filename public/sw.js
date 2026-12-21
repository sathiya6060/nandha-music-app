/* Nandha Music service worker.
 *
 * - Navigation (app shell): NETWORK-FIRST — fetch fresh, cache the fresh
 *   response, fall back to the cached shell ONLY when the network fails
 *   (offline). A stale shell can never be served while the network works,
 *   so every deployment reaches returning phones.
 * - Scripts / styles / fonts: cache-first (Vite hashes them), BUT only
 *   cache a response whose Content-Type matches the expected type. A
 *   response with an HTML content-type is NEVER cached under an asset
 *   URL — the old v1 worker cached Pages' SPA-fallback HTML under .js
 *   URLs, which then failed to parse and left a blank page.
 * - /sw.js and /version.json: network-first, NEVER cached.
 * - Same-origin covers / images: cache-first, capped at 200 entries /
 *   30 days. Cross-origin covers (Supabase storage) are NEVER
 *   intercepted: the worker routed every supabase.co request to the
 *   API branch (5s abort) before the cover branch, so live-host
 *   covers broke in-page while direct loads worked (21 Dec 2026).
 *   Opaque cross-origin responses were never cacheable anyway.
 * - API / metadata: network-first, short-lived cache fallback.
 * - Audio: ONLY user-pinned tracks are served from / stored in the
 *   'nandha-audio-v2' cache. Unpinned audio is fetched from the network
 *   and NEVER cached here (pinning is done by src/lib/pwa.js).
 * - Versioned cache names (v7); activation deletes every older cache
 *   (except pinned audio), so poisoned entries are gone for good.
 *   skipWaiting + clients.claim.
 * - Script/style bodies are validated, not just Content-Type: an
 *   empty/truncated CSS-typed cache entry once left React mounted
 *   completely unstyled. entry /assets/index-*.css must contain the
 *   --nandha-css-ready sentinel from theme.css; lazy route CSS only
 *   needs a non-empty text/css body. Invalid cached or
 *   network assets are discarded and refetched once bypassing cache.
 */

const SHELL_CACHE = 'nandha-shell-v7'
const API_CACHE = 'nandha-api-v7'
const AUDIO_CACHE = 'nandha-audio-v2'
const COVER_CACHE = 'nandha-covers-v7'
const FONT_CACHE = 'nandha-fonts-v7'

const MAX_COVERS = 200
const MAX_FONTS = 30
const MAX_API = 50
const COVER_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days
const API_TTL_MS = 5 * 60 * 1000 // 5 minutes
const FETCH_TIMEOUT_MS = 5000

// Google Fonts origins (L26): the only cross-origin hosts the worker
// touches. Fonts are static, credential-less assets — caching them
// (only when the Content-Type matches) keeps brand typography offline
// without weakening the SW posture: no auth, no cookies, and an opaque
// or mistyped response is never stored.

// NOTE: do NOT add '/index.html' here. Cloudflare Pages serves the shell
// at '/' only — '/index.html' returns 404 live (verified 16 Dec 2026),
// and cache.addAll() fails atomically on any non-2xx entry, which killed
// SW install and left console errors on every load. The navigation
// handler below still caches fresh shells under the '/index.html' cache
// key (a cache key, not a network fetch) for offline fallback.
const APP_SHELL = [
  '/',
  '/assets/nandha-logo.png',
]

// --- helpers ------------------------------------------------------------

function isAudioRequest(request) {
  const url = new URL(request.url)
  if (request.destination === 'audio') return true
  return /\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i.test(url.pathname)
}

function isCoverRequest(request) {
  if (request.destination === 'image') return true
  return /\.(png|jpe?g|webp|avif|svg)$/i.test(new URL(request.url).pathname)
}

function isApiRequest(request) {
  const url = new URL(request.url)
  // Storage objects (covers) are images, not API: classifying every
  // supabase.co URL as API sent covers through the 5s-abort API
  // branch and broke them in-page (21 Dec 2026, direct load OK).
  if (isCoverRequest(request)) return false
  if (url.pathname.includes('/storage/v1/')) return false
  return (
    url.pathname.startsWith('/api/') ||
    url.origin.includes('supabase.co') ||
    url.pathname.includes('/rest/v1/') ||
    url.pathname.includes('/auth/v1/')
  )
}

/** Never cache /sw.js or /version.json — freshness checks must hit the network. */
function isFreshnessRequest(request) {
  const url = new URL(request.url)
  return (
    url.origin === self.location.origin &&
    (url.pathname === '/sw.js' || url.pathname === '/version.json')
  )
}

/**
 * Expected Content-Type for a cacheable asset, by destination/extension.
 * Returns null for "no cacheable asset type" (e.g. documents).
 * An HTML response is NEVER cacheable under an asset URL.
 */
function expectedAssetType(request) {
  const url = new URL(request.url)
  const path = url.pathname.toLowerCase()
  if (request.destination === 'script' || path.endsWith('.js') || path.endsWith('.mjs')) {
    return 'javascript'
  }
  if (request.destination === 'style' || path.endsWith('.css')) return 'css'
  if (
    request.destination === 'font' ||
    path.endsWith('.woff2') ||
    path.endsWith('.woff') ||
    path.endsWith('.ttf') ||
    path.endsWith('.otf')
  ) {
    return 'font'
  }
  if (request.destination === 'image' || isCoverRequest(request)) return 'image'
  return null
}

function isCacheableAssetResponse(request, response) {
  if (!response || !response.ok) return false
  const contentType = (response.headers.get('content-type') || '').toLowerCase()
  // Poison guard: HTML must never be stored under an asset URL.
  if (contentType.includes('text/html')) return false
  const expected = expectedAssetType(request)
  if (!expected) return false
  if (expected === 'javascript') return contentType.includes('javascript')
  if (expected === 'css') return contentType.includes('css')
  if (expected === 'font') {
    return (
      contentType.includes('font') ||
      contentType.includes('octet-stream') ||
      contentType.includes('x-font')
    )
  }
  if (expected === 'image') {
    return contentType.includes('image') || contentType.includes('svg')
  }
  return false
}

async function fetchWithTimeout(request) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    return await fetch(request, { signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Body integrity for scripts/styles. Content-Type alone is not
 * enough: an empty or truncated CSS-typed response passes the type
 * check yet leaves the app unstyled. App CSS (/assets/*.css) must
 * also carry the theme sentinel. Lazy CSS chunks (AdminLayout,
 * dashboard, lists, ...) do not import theme.css, so requiring the
 * sentinel there rejects valid Admin CSS and crashes the route;
 * they only need a non-empty body. Other scripts/styles likewise.
 * Non-script/style assets skip the body read.
 */
async function hasValidAssetBody(request, response) {
  const expected = expectedAssetType(request)
  if (expected !== 'javascript' && expected !== 'css') return true
  try {
    const body = await response.clone().text()
    if (!body.trim()) return false
    const path = new URL(request.url).pathname.toLowerCase()
    if (expected === 'css' && /^\/assets\/index-[^/]+\.css$/.test(path)) {
      return body.includes('--nandha-css-ready')
    }
    return true
  } catch {
    return false
  }
}

async function isValidAssetResponse(request, response) {
  return (
    isCacheableAssetResponse(request, response) &&
    (await hasValidAssetBody(request, response))
  )
}

/**
 * Fetch a script/style, validating the body. An invalid first
 * response (empty/truncated/wrong) is retried once bypassing the
 * HTTP cache; a still-invalid asset throws so the boot guard can
 * self-recover instead of mounting an unstyled/broken app.
 */
async function fetchValidAsset(request) {
  const expected = expectedAssetType(request)
  const response = await fetchWithTimeout(request)
  if (expected !== 'javascript' && expected !== 'css') return response
  if (await isValidAssetResponse(request, response)) return response
  const retry = await fetchWithTimeout(new Request(request, { cache: 'reload' }))
  if (await isValidAssetResponse(request, retry)) return retry
  throw new Error('invalid asset')
}

async function validCachedAsset(cache, request, options) {
  const cached = await cache.match(request, options)
  if (!cached) return null
  if (await isValidAssetResponse(request, cached)) return cached
  await cache.delete(request, options).catch(() => {})
  return null
}

async function trimCache(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName)
    const keys = await cache.keys()
    if (keys.length <= maxEntries) return
    // Cache.keys() returns in insertion order — delete the oldest first.
    const excess = keys.slice(0, keys.length - maxEntries)
    await Promise.all(excess.map((key) => cache.delete(key)))
  } catch {
    /* trimming is best-effort */
  }
}

async function trimCoversByAge() {
  try {
    const cache = await caches.open(COVER_CACHE)
    const keys = await cache.keys()
    const now = Date.now()
    await Promise.all(
      keys.map(async (key) => {
        const res = await cache.match(key)
        const dateHeader = res?.headers.get('date')
        const storedAt = dateHeader ? Date.parse(dateHeader) : Number.NaN
        if (Number.isFinite(storedAt) && now - storedAt > COVER_TTL_MS) {
          await cache.delete(key)
        }
      }),
    )
  } catch {
    /* best-effort */
  }
}

// --- lifecycle ----------------------------------------------------------

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE)
      // Per-entry precache (not addAll): one missing/renamed asset must
      // never fail the whole install again.
      await Promise.all(
        APP_SHELL.map((url) => cache.add(url).catch(() => {})),
      )
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const allowed = new Set([SHELL_CACHE, API_CACHE, AUDIO_CACHE, COVER_CACHE, FONT_CACHE])
      const names = await caches.keys()
      await Promise.all(
        names.filter((name) => !allowed.has(name)).map((name) => caches.delete(name)),
      )
      await trimCoversByAge()
      await self.clients.claim()
    })(),
  )
})

// Item 19 — Background Sync: when a queued-play flush was
// registered ('nandha-play-flush'), wake the page so it can flush
// the durable play queue. The worker cannot insert into Supabase
// itself (the session lives in the page), so it only messages the
// clients; registerServiceWorker() forwards the message to
// flushPlays(). If no client is open, the queue flushes on the next
// app launch (App.jsx calls flushPlays on mount) or on the next
// 'online' event.
self.addEventListener('sync', (event) => {
  if (event.tag !== 'nandha-play-flush') return
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ includeUncontrolled: true })
      clients.forEach((client) => {
        client.postMessage({ type: 'nandha-flush-plays' })
      })
    })(),
  )
})

// --- fetch routing ------------------------------------------------------

/** True for self-hosted font files (item #13) — same-origin
 *  /fonts/*.woff2 served from the dedicated font cache. Google Fonts
 *  is no longer used: no cross-origin font host exists any more. */
function isSelfHostedFontRequest(request) {
  const url = new URL(request.url)
  return (
    url.origin === self.location.origin &&
    url.pathname.startsWith('/fonts/') &&
    url.pathname.toLowerCase().endsWith('.woff2')
  )
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  // Only handle same-origin + Supabase origins; leave everything
  // else alone. (Fonts are same-origin now — item #13 — so there is
  // no third origin to allowlist any more.)
  if (
    url.origin !== self.location.origin &&
    !url.origin.includes('supabase.co')
  ) {
    return
  }

  // 0a. Cross-origin images (Supabase storage covers) — do not
  // intercept at all. Direct browser loads work; worker fetch adds
  // the 5s abort + opaque/COEP failure modes and can never cache
  // the opaque response. Broken=0 gate: live-cover E2E.
  if (url.origin !== self.location.origin && isCoverRequest(request)) {
    return
  }

  // 0. Freshness files — always network, never cached.
  if (isFreshnessRequest(request)) {
    event.respondWith(fetchWithTimeout(request))
    return
  }

  // 0b. Self-hosted fonts — cache-first in their own cache (L26).
  // The woff2 files under /fonts/ are static and same-origin, so the
  // Content-Type check below can read them; anything mistyped is never
  // stored. Offline loads keep the brand fonts instead of falling back
  // to system-ui.
  if (isSelfHostedFontRequest(request)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(FONT_CACHE)
        const cached = await validCachedAsset(cache, request)
        if (cached) return cached
        const response = await fetchWithTimeout(request)
        if (response.ok && isCacheableAssetResponse(request, response)) {
          cache.put(request, response.clone()).catch(() => {})
          trimCache(FONT_CACHE, MAX_FONTS).catch(() => {})
        }
        return response
      })(),
    )
    return
  }

  // 1. Audio — pinned only. Serve from 'nandha-audio-v2' if pinned,
  //    otherwise go to network and DO NOT cache the response.
  // SECURITY FIX (song protection): pinned full songs are stored under
  // /pinned-audio/<id>.mp3. The app reads them ONLY through the Cache
  // API behind the signed-in gate (getPinnedAudioBlobUrl). A direct
  // request for that path (typed URL, guest, another person on the
  // device) used to be answered from the cache — a full song with no
  // sign-in. Refuse it outright.
  if (new URL(request.url).pathname.startsWith('/pinned-audio/')) {
    event.respondWith(new Response(null, { status: 404 }))
    return
  }
  if (isAudioRequest(request)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(AUDIO_CACHE)
        const pinned = await cache.match(request, { ignoreSearch: true })
        if (pinned) return pinned
        // Range requests (seeking) must hit the network directly.
        return fetch(request)
      })(),
    )
    return
  }

  // 2. API / metadata — network-first, 5-minute cache fallback.
  // M8 fix (item 19): NEVER cache a response to a request that
  // carries an Authorization header — the response may be
  // per-user, and the old code stored it under the request URL for
  // any later caller on the device. The cache is also capped at 50
  // entries (oldest first) — it used to grow without bound. In
  // practice the Supabase client sends Authorization on every
  // request, so almost nothing is cached any more: the offline
  // fallback for catalog reads is the app's honest error state,
  // and offline playback is the pinned-audio path (section 1).
  if (isApiRequest(request)) {
    event.respondWith(
      (async () => {
        try {
          const response = await fetchWithTimeout(request)
          if (response.ok && !request.headers.has('authorization')) {
            const cache = await caches.open(API_CACHE)
            cache.put(request, response.clone()).catch(() => {})
            trimCache(API_CACHE, MAX_API).catch(() => {})
          }
          return response
        } catch {
          const cache = await caches.open(API_CACHE)
          const cached = await cache.match(request)
          if (cached) {
            const dateHeader = cached.headers.get('date')
            const storedAt = dateHeader ? Date.parse(dateHeader) : Number.NaN
            if (!Number.isFinite(storedAt) || Date.now() - storedAt < API_TTL_MS) {
              return cached
            }
          }
          throw new Error('offline')
        }
      })(),
    )
    return
  }

  // 3. Same-origin covers / images — cache-first, capped 200 / 30 days.
  //    (Cross-origin covers returned at 0a, never intercepted.)
  if (isCoverRequest(request)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(COVER_CACHE)
        const cached = await validCachedAsset(cache, request, { ignoreSearch: true })
        if (cached) return cached
        try {
          const response = await fetchWithTimeout(request)
          if (isCacheableAssetResponse(request, response)) {
            cache.put(request, response.clone()).catch(() => {})
            // S9383: trimCache() is async — a rejection must not float.
            trimCache(COVER_CACHE, MAX_COVERS).catch(() => {})
          }
          return response
        } catch {
          // Offline + not cached: fall back to the app icon if it was a
          // cover-ish request, else rethrow.
          const fallback = await cache.match('/assets/nandha-logo.png')
          if (fallback) return fallback
          throw new Error('offline')
        }
      })(),
    )
    return
  }

  // 4. Navigation (app shell) — NETWORK-FIRST. Fetch fresh, cache the
  //    fresh shell, fall back to the cached shell ONLY when offline.
  //    This is what makes every deployment reach returning phones.
  if (
    request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname === '/index.html'
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE)
        try {
          const response = await fetchWithTimeout(request)
          if (response.ok && url.origin === self.location.origin) {
            const contentType = (response.headers.get('content-type') || '').toLowerCase()
            if (contentType.includes('text/html')) {
              cache.put('/index.html', response.clone()).catch(() => {})
            }
          }
          return response
        } catch {
          const shell =
            (await cache.match(request, { ignoreSearch: true })) ||
            (await cache.match('/index.html'))
          if (shell) return shell
          throw new Error('offline')
        }
      })(),
    )
    return
  }

  // 5. Scripts / styles / fonts + anything else same-origin — cache-first
  //    (Vite hashes them), but ONLY for a matching Content-Type. An HTML
  //    response under an asset URL is never cached (poison guard).
  event.respondWith(
    (async () => {
      const cache = await caches.open(SHELL_CACHE)
      const cached = await validCachedAsset(cache, request)
      if (cached) return cached
      try {
        const response = await fetchValidAsset(request)
        if (
          response.ok &&
          url.origin === self.location.origin &&
          (await isValidAssetResponse(request, response))
        ) {
          cache.put(request, response.clone()).catch(() => {})
        }
        return response
      } catch {
        throw new Error('offline')
      }
    })(),
  )
})

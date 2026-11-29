// E2E — offline downloads (item 19). Nandha Music, 29 Nov 2026.
//
// Proves in a real browser (Playwright offline emulation):
//  1. a pinned track plays while offline — signed-in only;
//  2. an expired pin shows "Download again" instead of playing;
//  3. plays queued while offline flush to play_events on reconnect.
//
// Backend-only tests: they skip in CI (unconfigured mode, see
// e2e/mode.js) — no backend, no catalog, nothing to pin.
//
// Seams (documented, not hidden):
//  - The signed-in user is a SEEDED Supabase session in localStorage
//    (sb-<ref>-auth-token, far-future expiry): supabase-js accepts it
//    from storage without a network round-trip, and the app's
//    checkBlockedStatus fails closed to "not blocked" on a bad token.
//    No real credentials are used; the session can only read public
//    data and the tests never write to the real backend.
//  - The pinned bytes are a synthesized 10 s WAV (no audio file is
//    fetched): the pin store is the Cache API + localStorage meta,
//    exactly what cachePinnedTrack writes — the test seeds the same
//    shape instead of minting a real signed URL.
//  - The queued-play flush is intercepted at the REST boundary
//    (tracks lookup + play_events insert) so the test proves the
//    app's queue -> resolve -> insert -> drop chain without writing
//    rows to the real database. The service worker is unregistered
//    for the flush test so the interception sees the page's fetches
//    directly (a controlling worker's own fetch() is not routable).
import { test, expect } from '@playwright/test'
import { TRACK_TA, detectMode, dismissCookies } from './mode.js'

const TRACK_ID = 'vaazhvinil-orumurayenum'
const TRACK_UUID = '11111111-1111-1111-1111-111111111111'
const USER_ID = '22222222-2222-2222-2222-222222222222'
const USER_EMAIL = 'e2e-offline@example.test'
const PIN_CACHE = 'nandha-audio-v2'
const PIN_KEY = `/pinned-audio/${TRACK_ID}.mp3`
const QUEUE_KEY = 'nandha-play-queue-v1'

test.beforeEach(async ({ page }) => {
  await detectMode(page)
  await dismissCookies(page)
})

/** 10 s 440 Hz sine WAV, 8 kHz 16-bit mono — synthesized, no fixture file. */
function wavBase64(seconds = 10) {
  const rate = 8000
  const samples = rate * seconds
  const buf = Buffer.alloc(44 + samples * 2)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + samples * 2, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20) // PCM
  buf.writeUInt16LE(1, 22) // mono
  buf.writeUInt32LE(rate, 24)
  buf.writeUInt32LE(rate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i += 1) {
    const s = Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 12000)
    buf.writeInt16LE(s, 44 + i * 2)
  }
  return buf.toString('base64')
}

/** Fake Supabase session JWT (header.payload.signature, unsigned). */
function fakeJwt() {
  const b64 = (o) =>
    Buffer.from(JSON.stringify(o)).toString('base64url')
  const header = b64({ alg: 'none', typ: 'JWT' })
  const payload = b64({
    sub: USER_ID,
    email: USER_EMAIL,
    aud: 'authenticated',
    role: 'authenticated',
    iat: 1700000000,
    exp: 9999999999,
  })
  return `${header}.${payload}.x`
}

/** Supabase project ref, read from the served JS bundle in-page. */
async function getSupabaseRef(page) {
  return page.evaluate(async () => {
    const scripts = performance
      .getEntriesByType('resource')
      .map((e) => e.name)
      .filter((n) => n.includes('/assets/') && n.endsWith('.js'))
    for (const url of scripts) {
      const text = await fetch(url)
        .then((r) => r.text())
        .catch(() => '')
      const m = text.match(/https:\/\/([a-z0-9-]+)\.supabase\.co/)
      if (m) return m[1]
    }
    return null
  })
}

/** Seed a signed-in session, then reload so the app restores it. */
async function seedSignedIn(page) {
  const ref = await getSupabaseRef(page)
  expect(ref, 'supabase project ref found in the bundle').toBeTruthy()
  const session = {
    access_token: fakeJwt(),
    refresh_token: 'e2e-fake-refresh-token',
    expires_in: 3600,
    expires_at: 9999999999,
    token_type: 'bearer',
    user: {
      id: USER_ID,
      email: USER_EMAIL,
      aud: 'authenticated',
      role: 'authenticated',
      app_metadata: {},
      user_metadata: {},
      created_at: '2026-01-01T00:00:00.000Z',
    },
  }
  await page.evaluate(
    ({ key, value }) => localStorage.setItem(key, JSON.stringify(value)),
    { key: `sb-${ref}-auth-token`, value: session },
  )
  await page.reload()
  // The avatar button carries the signed-in email in its label.
  await expect(
    page.getByRole('button', { name: USER_EMAIL }),
  ).toBeVisible({ timeout: 15000 })
}

/** Seed a pin (Cache API bytes + localStorage meta) for the real track. */
async function seedPin(page, { pinnedAt = Date.now() } = {}) {
  await page.evaluate(
    async ({ cacheName, key, trackId, title, pinnedAt: at, b64 }) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const cache = await caches.open(cacheName)
      await cache.put(
        key,
        new Response(new Blob([bytes], { type: 'audio/wav' }), {
          headers: {
            'Content-Type': 'audio/wav',
            'Content-Length': String(bytes.length),
          },
        }),
      )
      localStorage.setItem(
        'nandha-pinned-meta',
        JSON.stringify([{ url: key, trackId, title, pinnedAt: at }]),
      )
    },
    {
      cacheName: PIN_CACHE,
      key: PIN_KEY,
      trackId: TRACK_ID,
      title: TRACK_TA,
      pinnedAt,
      b64: wavBase64(),
    },
  )
}

test('pinned track plays while offline (signed-in)', async ({ page, context }) => {
  // 120 s: the first test in the worker pays detectMode's cold-feed
  // race (up to 30 s behind the dev egress proxy) plus a session
  // restore and a reload before the click even happens.
  test.setTimeout(120 * 1000)
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — no catalog track to pin')
  await seedSignedIn(page)
  await seedPin(page)

  await page.goto('/library')
  // Storage meter + per-track size render from the seeded pin.
  await expect(page.getByText(/of .* used/i).first()).toBeVisible({ timeout: 15000 })
  await expect(page.getByText('156.3 KB').first()).toBeVisible()
  await expect(page.locator('.pinned-row__main').first()).toBeVisible()

  // Go offline, then play the pinned row: the player must serve the
  // cached bytes (blob: src) instead of minting a signed URL. The
  // test deliberately does NOT wait for the catalog — the pin plays
  // from its bytes even when the catalog cannot load (the seeded
  // session 401s catalog reads; a real signed-in user with a loaded
  // catalog takes the same blob path through the same gate).
  await context.setOffline(true)
  await page.locator('.pinned-row__main').first().click()
  await page.waitForFunction(
    () => {
      const audio = document.querySelector('audio')
      return (
        audio &&
        audio.src.startsWith('blob:') &&
        !audio.paused &&
        audio.currentTime > 0.2
      )
    },
    { timeout: 15000 },
  )
  // The bar shows the title twice (title + artist fallback for the
  // synthetic catalog-less track), so take the first match.
  await expect(page.locator('.player-bar').getByText(TRACK_TA).first()).toBeVisible()
  await context.setOffline(false)
})

test('expired pin shows Download again instead of playing', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — no catalog track to pin')
  // 8 days ago: past the 7-day pin TTL, so Library must move it to
  // the expired list (bytes deleted) instead of offering playback.
  await seedPin(page, { pinnedAt: Date.now() - 8 * 24 * 60 * 60 * 1000 })
  await page.goto('/library')
  await expect(
    page.getByRole('heading', { name: 'Expired downloads' }),
  ).toBeVisible({ timeout: 15000 })
  await expect(
    page.getByRole('button', { name: 'Download again' }).first(),
  ).toBeVisible()
  // The expired rows reuse the .pinned-row__main class (as a span),
  // so scope the "no playable pinned row" check to the pinned section.
  await expect(
    page.locator('section[aria-label="Pinned for offline"] .pinned-row__main'),
  ).toHaveCount(0)
})

test('queued plays flush on reconnect', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — no Supabase client to flush through')
  // Unregister the service worker first: a controlling worker's own
  // fetch() is not visible to page.route, and the flush must be
  // observed at the REST boundary below. Stub future registration
  // too — the app re-registers on every mount in PROD, and the
  // reload that triggers the flush would otherwise re-install it.
  await page.evaluate(async () => {
    const regs = await navigator.serviceWorker.getRegistrations()
    await Promise.all(regs.map((r) => r.unregister()))
  })
  await page.addInitScript(() => {
    try {
      // eslint-disable-next-line no-undef
      navigator.serviceWorker.register = () =>
        Promise.reject(new Error('e2e: service worker disabled for this test'))
    } catch {
      /* the container is not patchable — the unregister above stands */
    }
  })
  await page.reload()

  let insertSeen = false
  await page.route('**/rest/v1/tracks*', async (route) => {
    const url = new URL(route.request().url())
    if (url.searchParams.get('select') === 'id,slug') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([{ id: TRACK_UUID, slug: TRACK_ID }]),
      })
      return
    }
    await route.continue()
  })
  await page.route('**/rest/v1/play_events*', async (route) => {
    insertSeen = true
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: '[]',
    })
  })

  // Plays recorded while offline (the durable queue is the seam
  // recordPlay writes to — enqueuePlays is unit-tested; here the
  // queue is the state a closed offline tab leaves behind).
  await page.evaluate(
    ({ key, trackId }) =>
      localStorage.setItem(
        key,
        JSON.stringify([{ trackId, count: 2, queuedAt: Date.now() - 60000 }]),
      ),
    { key: QUEUE_KEY, trackId: TRACK_ID },
  )
  // Reconnect + relaunch: the App mount flush drains the queue.
  // The queue is stored as '[]' (not removed) after a successful
  // flush — assert the parsed queue is empty, and that the insert
  // was actually observed at the REST boundary.
  await page.reload()
  await expect
    .poll(
      async () =>
        page.evaluate(
          (key) => JSON.parse(localStorage.getItem(key) ?? '[]'),
          QUEUE_KEY,
        ),
      { timeout: 15000 },
    )
    .toEqual([])
  expect(insertSeen).toBe(true)
})

// E2E — user-playlist CRUD (backlog item #3, 29 Nov 2026).
// Runs in both environments (see e2e/mode.js):
//  - local (backend): full flows — add via TrackRow menu + Track
//    page, remove, reorder, mocked signed-in sync.
//  - CI (unconfigured): localStorage-only flows — create, rename,
//    delete, empty-state scoping (no backend track rows exist there).
// Guests persist in localStorage; the signed-in test uses a MOCKED
// session (a locally-stored Supabase session with a UUID user id —
// no real account exists on this VM) + intercepted PostgREST calls,
// so it proves the write-through fires without any credentials.
import { test, expect } from '@playwright/test'
import { TRACK_TA, detectMode, dismissCookies } from './mode.js'

const USER_PLAYLISTS_KEY = 'nandha-user-playlists'
const TRACK_ID = 'vaazhvinil-orumurayenum'
const PLAYLIST_TITLE = 'E2E Mix'

async function seedPlaylist(page, title = PLAYLIST_TITLE, trackIds = []) {
  await page.evaluate(
    ([key, list]) => localStorage.setItem(key, JSON.stringify(list)),
    [
      USER_PLAYLISTS_KEY,
      [
        {
          id: 'user-e2e-1',
          title,
          description: '',
          cover: null,
          trackIds,
          isUser: true,
          createdAt: new Date().toISOString(),
        },
      ],
    ],
  )
}

async function readPlaylists(page) {
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) || '[]'),
    USER_PLAYLISTS_KEY,
  )
}

test.beforeEach(async ({ page }) => {
  await detectMode(page)
  await dismissCookies(page)
  // Start every test with no user playlists (each test seeds its own).
  await page.evaluate((key) => localStorage.removeItem(key), USER_PLAYLISTS_KEY)
})

test('create playlist from /playlists, toast, and persists across reload', async ({ page }) => {
  await page.goto('/playlists')
  await expect(page.getByText('No playlists yet')).toBeVisible()
  await page.getByRole('button', { name: 'Create playlist' }).click()
  await page.getByLabel('Playlist name').fill(PLAYLIST_TITLE)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Playlist created')).toBeVisible()
  await expect(page.getByText(PLAYLIST_TITLE)).toBeVisible()
  await page.reload()
  await expect(page.getByText(PLAYLIST_TITLE)).toBeVisible()
  const stored = await readPlaylists(page)
  expect(stored).toHaveLength(1)
  expect(stored[0].title).toBe(PLAYLIST_TITLE)
})

test('empty state appears only in Your Playlists, never in the curated section', async ({ page }) => {
  await page.goto('/playlists')
  // Exactly one "No playlists yet" on the whole page, inside the
  // Your Playlists section — the curated section shows nothing
  // (it is hidden entirely when empty).
  await expect(page.getByText('No playlists yet')).toHaveCount(1)
  const yours = page.locator('section', { hasText: 'Your Playlists' })
  await expect(yours.getByText('No playlists yet')).toBeVisible()
  await expect(page.getByText('Curated by Nandha Music')).toHaveCount(0)
})

test('rename a user playlist on its detail page', async ({ page }) => {
  await page.goto('/playlists')
  await seedPlaylist(page)
  await page.reload()
  await page.getByText(PLAYLIST_TITLE).click()
  await expect(page.getByRole('heading', { name: PLAYLIST_TITLE })).toBeVisible()
  await page.getByRole('button', { name: 'Rename playlist' }).click()
  await page.getByLabel('Playlist name').fill('E2E Renamed')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Playlist renamed')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'E2E Renamed' })).toBeVisible()
  expect((await readPlaylists(page))[0].title).toBe('E2E Renamed')
})

test('delete asks for confirmation — cancel keeps it, confirm deletes it', async ({ page }) => {
  await page.goto('/playlists')
  await seedPlaylist(page)
  await page.reload()
  await page.getByText(PLAYLIST_TITLE).click()
  await expect(page.getByRole('heading', { name: PLAYLIST_TITLE })).toBeVisible()
  await page.getByRole('button', { name: 'Delete playlist' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText(PLAYLIST_TITLE)).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('heading', { name: PLAYLIST_TITLE })).toBeVisible()
  expect(await readPlaylists(page)).toHaveLength(1)
  await page.getByRole('button', { name: 'Delete playlist' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByText('Playlist deleted')).toBeVisible()
  await expect(page).toHaveURL(/\/playlists$/)
  expect(await readPlaylists(page)).toHaveLength(0)
})

test('add a track via the TrackRow overflow menu picker', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — no track rows to add from')
  await page.goto('/playlists')
  await seedPlaylist(page)
  await page.goto('/search')
  await page.locator('#main input[type="search"]').fill('Vaazhvinil')
  await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: /More options/ }).first().click()
  await page.getByRole('menuitem', { name: 'Add to playlist' }).click()
  const dialog = page.getByRole('dialog', { name: /Add to playlist/ })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: new RegExp(PLAYLIST_TITLE) }).click()
  await expect(page.getByText('Added to playlist')).toBeVisible()
  expect((await readPlaylists(page))[0].trackIds).toContain(TRACK_ID)
  // Opening the picker again shows the track as already added.
  await page.getByRole('button', { name: /More options/ }).first().click()
  await page.getByRole('menuitem', { name: 'Add to playlist' }).click()
  const again = page.getByRole('dialog', { name: /Add to playlist/ })
  await expect(again.getByRole('button', { name: new RegExp(PLAYLIST_TITLE) })).toBeDisabled()
  await expect(again.getByText('Already in this playlist')).toBeVisible()
  await page.keyboard.press('Escape')
})

test('add a track via a brand-new playlist from the picker', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — no track rows to add from')
  await page.goto('/search')
  await page.locator('#main input[type="search"]').fill('Vaazhvinil')
  await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: /More options/ }).first().click()
  await page.getByRole('menuitem', { name: 'Add to playlist' }).click()
  const dialog = page.getByRole('dialog', { name: /Add to playlist/ })
  await expect(dialog.getByText('Create your first playlist')).toBeVisible()
  await dialog.getByRole('button', { name: 'New playlist' }).click()
  await dialog.getByLabel('Playlist name').fill('Picker Fresh')
  await dialog.getByRole('button', { name: 'Create and add' }).click()
  await expect(page.getByText('Added to playlist')).toBeVisible()
  const stored = await readPlaylists(page)
  expect(stored).toHaveLength(1)
  expect(stored[0].title).toBe('Picker Fresh')
  expect(stored[0].trackIds).toEqual([TRACK_ID])
  // Guest persistence: still there after a reload.
  await page.reload()
  expect((await readPlaylists(page))[0].trackIds).toEqual([TRACK_ID])
})

test('add a track from the Track page button', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — no track page to add from')
  await page.goto('/playlists')
  await seedPlaylist(page)
  await page.goto(`/track/${TRACK_ID}`)
  await expect(page.getByRole('heading', { name: TRACK_TA })).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: 'Add to playlist' }).click()
  const dialog = page.getByRole('dialog', { name: /Add to playlist/ })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: new RegExp(PLAYLIST_TITLE) }).click()
  await expect(page.getByText('Added to playlist')).toBeVisible()
  expect((await readPlaylists(page))[0].trackIds).toContain(TRACK_ID)
})

test('remove a track and reorder on a user playlist detail page', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — track rows need the catalog')
  await page.goto('/playlists')
  await seedPlaylist(page, PLAYLIST_TITLE, [
    'vaazhvinil-orumurayenum',
    'malaiyoram-veesiya-kaatre',
    'marakka-mudiyuma',
  ])
  await page.goto('/playlist/user-e2e-1')
  await expect(page.getByRole('heading', { name: PLAYLIST_TITLE })).toBeVisible({ timeout: 30000 })
  // Move the first track down: order becomes malaiyoram, vaazhvinil, marakka.
  await page.getByRole('button', { name: /Move down/ }).first().click()
  await expect(page.getByText('Playlist order saved')).toBeVisible()
  expect((await readPlaylists(page))[0].trackIds).toEqual([
    'malaiyoram-veesiya-kaatre',
    'vaazhvinil-orumurayenum',
    'marakka-mudiyuma',
  ])
  // Remove the (now second) Vaazhvinil row.
  await page.getByRole('button', { name: 'Remove from playlist' }).nth(1).click()
  await expect(page.getByText('Removed from playlist')).toBeVisible()
  expect((await readPlaylists(page))[0].trackIds).toEqual([
    'malaiyoram-veesiya-kaatre',
    'marakka-mudiyuma',
  ])
})

test.describe('mobile detail rows', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('detail row title stays readable at 390px', async ({ page }) => {
    const mode = await detectMode(page)
    test.skip(mode === 'unconfigured', 'no backend in CI — track rows need the catalog')
    // Regression (29 Nov 2026): with the up/down/remove column next
    // to the TrackRow's like + queue + duration, the title was
    // squeezed to ~20px at 390px — unreadable while reordering.
    // The ≤480px rule hides like/queue/duration on detail rows
    // only; the title must keep a usable width.
    await page.goto('/playlists')
    await seedPlaylist(page, PLAYLIST_TITLE, [TRACK_ID])
    await page.goto('/playlist/user-e2e-1')
    await expect(page.getByRole('heading', { name: PLAYLIST_TITLE })).toBeVisible({ timeout: 30000 })
    const title = page.locator('.playlist-row .track-row__title-btn').first()
    await expect(title).toBeVisible()
    const box = await title.boundingBox()
    expect(box?.width).toBeGreaterThan(80)
    // The ⋯ menu (Add to playlist) and play stay visible.
    await expect(page.locator('.playlist-row .atp-menu-wrap').first()).toBeVisible()
  })
})

test.describe('signed-in sync (mocked session)', () => {
  // The service worker re-issues Supabase GETs from its own context,
  // which page.route cannot intercept — with it live, the merge's
  // GETs hit the real backend with the fake JWT (401) and the merge
  // aborts before any push (the sync test then times out on the
  // playlists POST). Blocking the worker keeps every Supabase call
  // routable; the app boots fine without it (register catches the
  // failure). The catalog below is the REAL live track list,
  // captured from the backend on 29 Nov 2026 — the search/track
  // rows the test clicks are genuine rows, not invented data.
  test.use({ serviceWorkers: 'block' })

  test('signed-in sync path (mocked session): adding a track fires the remote write', async ({
    page,
  }) => {
    const mode = await detectMode(page)
    test.skip(mode === 'unconfigured', 'no backend in CI — sync needs the configured client')
    // Mock the Supabase session + the sync-only PostgREST calls. The
    // session is stored locally (getSession reads it without a network
    // call); the blocked/admin RPCs and the library tables answer from
    // the interceptor, while the catalog reads answer from the canned
    // live rows above. No real account or password is involved.
    const userId = '11111111-2222-3333-4444-555555555555'
    const trackUuid = '02bf3f77-0b5c-4dfc-8d68-030ff076d47e' // vaazhvinil-orumurayenum
    const remotePlaylistId = '99999999-8888-7777-6666-555555555555'
    const syncRequests = []
    const playlistTracksPosts = []
    const CANNED_TRACKS = [{"id":"02bf3f77-0b5c-4dfc-8d68-030ff076d47e","slug":"vaazhvinil-orumurayenum","title_en":"Vaazhvinil Orumurayenum","title_ta":"வாழ்வினில் ஒருமுறையேனும்","artist_id":"24f966e7-6182-4ee9-aab8-668b64ff96c0","album_id":"fbb9ed80-6e06-409d-a9a5-f0ced14a1c63","composer":"Siddha Guruji","lyricist":null,"genre":"Devotional","language":"Tamil","duration_sec":224,"audio_128_url":"audio/vaazhvinil-orumurayenum.mp3","audio_320_url":"audio/vaazhvinil-orumurayenum.mp3","cover_url":"https://qldhyzgpxuzpsymongvf.supabase.co/storage/v1/object/public/covers/covers/vaazhvinil-orumurayenum-1795860725160.webp","status":"published","plays":1,"release_date":"2026-12-10","hook_start_sec":0,"hook_duration_sec":30,"description":null,"story":"திருவண்ணாமலை கிரிவலம் பற்றிய பாடல். வாழ்வில் ஒருமுறையேனும் அண்ணாமலை மலையைச் சுற்றி வர வேண்டும் என்ற பக்தியின் குரல்.","scheduled_at":null},{"id":"8e0efaed-0b28-4c12-b3bb-f7bffc9cd4ab","slug":"malaiyoram-veesiya-kaatre","title_en":"Malaiyoram Veesiya Kaatre","title_ta":"மலையோரம் வீசிய காற்றே","artist_id":"24f966e7-6182-4ee9-aab8-668b64ff96c0","album_id":"bc0a6b06-9aa2-48e5-a2e5-3cdd1737a462","composer":null,"lyricist":null,"genre":"Love","language":"Tamil","duration_sec":351,"audio_128_url":"audio/malaiyoram-veesiya-kaatre.mp3","audio_320_url":"audio/malaiyoram-veesiya-kaatre.mp3","cover_url":"https://qldhyzgpxuzpsymongvf.supabase.co/storage/v1/object/public/covers/malaiyoram-veesiya-kaatre-cover-800.jpg","status":"published","plays":14,"release_date":null,"hook_start_sec":63,"hook_duration_sec":12,"description":null,"story":null,"scheduled_at":null},{"id":"8ec456e3-b32f-467f-a1e6-d91af9dc498e","slug":"marakka-mudiyuma","title_en":"Marakka Mudiyuma","title_ta":"மறக்க முடியுமா?","artist_id":"24f966e7-6182-4ee9-aab8-668b64ff96c0","album_id":"4c8c113e-69d9-402f-bc86-9c54f4d3830b","composer":"Siddha Guruji","lyricist":null,"genre":"Love","language":"Tamil","duration_sec":254,"audio_128_url":"audio/marakka-mudiyuma.mp3","audio_320_url":"audio/marakka-mudiyuma.mp3","cover_url":"https://qldhyzgpxuzpsymongvf.supabase.co/storage/v1/object/public/covers/marakka-mudiyuma-cover-800.jpg","status":"published","plays":4,"release_date":null,"hook_start_sec":null,"hook_duration_sec":null,"description":null,"story":null,"scheduled_at":null},{"id":"8088c5c9-cefb-4a3d-80e7-7e65e057912f","slug":"test-song","title_en":"TEST Song","title_ta":"TEST பாடல்","artist_id":"24f966e7-6182-4ee9-aab8-668b64ff96c0","album_id":null,"composer":"Ghgg","lyricist":"Jhhh","genre":"Melody","language":"Tamil","duration_sec":218,"audio_128_url":"audio/test-song.mp3","audio_320_url":"audio/test-song.mp3","cover_url":"https://qldhyzgpxuzpsymongvf.supabase.co/storage/v1/object/public/covers/covers/test-song-1795881312429.webp","status":"published","plays":1,"release_date":null,"hook_start_sec":0,"hook_duration_sec":30,"description":"Gggt","story":null,"scheduled_at":null}]
    await page.route('**/rest/v1/rpc/is_blocked', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: 'false' }),
    )
    await page.route('**/rest/v1/rpc/is_admin', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: 'false' }),
    )
    await page.route('**/rest/v1/profiles*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
    )
    await page.route('**/rest/v1/liked_tracks*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
    )
    await page.route('**/rest/v1/followed_artists*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
    )
    await page.route('**/rest/v1/artists*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
    )
    await page.route('**/rest/v1/albums*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
    )
    await page.route('**/rest/v1/tracks*', async (route) => {
      const url = route.request().url()
      // Slug -> uuid resolution for the sync path (resolveTrackDbIds
      // queries slug=in.(...)); a single-track read uses slug=eq...
      // PostgREST URL-encodes the parens (%28/%29), so decode
      // before matching — a literal 'slug=in.(' split never matches
      // (caught 29 Nov 2026: the uuid never resolved, so the
      // playlist_tracks POST carried no track).
      const decodedUrl = decodeURIComponent(url)
      const inMatch = decodedUrl.match(/slug=in\.\(([^)]*)\)/)
      if (inMatch) {
        const slugs = inMatch[1].split(',').map((s) => s.trim()).filter(Boolean)
        const rows = CANNED_TRACKS.filter((r) => slugs.includes(r.slug)).map((r) => ({
          id: r.id,
          slug: r.slug,
        }))
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) })
      }
      const eqMatch = decodedUrl.match(/slug=eq\.([^&]*)/)
      if (eqMatch) {
        const row = CANNED_TRACKS.find((r) => r.slug === eqMatch[1])
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(row || {}) })
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(CANNED_TRACKS) })
    })
    await page.route('**/rest/v1/playlists*', async (route) => {
      const req = route.request()
      if (req.method() === 'GET') {
        // Curated reads and the merge's owner read both answer empty
        // here — the merge then pushes the local playlist below.
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
      }
      if (req.method() === 'POST') {
        syncRequests.push({ table: 'playlists', method: 'POST' })
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ id: remotePlaylistId }),
        })
      }
      if (req.method() === 'PATCH' || req.method() === 'DELETE') {
        // The write-through updates the remote title, then rewrites
        // its tracks — with a mocked session these must answer
        // locally, or the push aborts before the playlist_tracks
        // write this test is proving.
        syncRequests.push({ table: 'playlists', method: req.method() })
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
      }
      return route.continue()
    })
    await page.route('**/rest/v1/playlist_tracks*', async (route) => {
      const req = route.request()
      if (req.method() === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
      }
      syncRequests.push({ table: 'playlist_tracks', method: req.method() })
      if (req.method() === 'POST') playlistTracksPosts.push(req.postData() || '')
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    })

    // Seed the mocked session BEFORE the app boots, with a local
    // playlist already present so the sign-in merge pushes it. The
    // Supabase project ref comes from a real catalog request the app
    // just made (never from a hardcoded host or an env var — the test
    // runner does not load the app's .env).
    const supabaseReqPromise = page.waitForRequest(
      (req) => /\.supabase\.co\/rest\/v1\//.test(req.url()),
      { timeout: 30000 },
    )
    await page.goto('/playlists')
    const supabaseReq = await supabaseReqPromise
    const projectRef = new URL(supabaseReq.url()).hostname.split('.')[0]
    await seedPlaylist(page)
    const exp = Math.floor(Date.now() / 1000) + 3600
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
    const payload = Buffer.from(
      JSON.stringify({ sub: userId, email: 'e2e-mock@nandhamusic.test', exp, role: 'authenticated' }),
    ).toString('base64url')
    const fakeJwt = `${header}.${payload}.mock-signature`
    await page.evaluate(
      ([key, session]) => localStorage.setItem(key, JSON.stringify(session)),
      [
        `sb-${projectRef}-auth-token`,
        {
          access_token: fakeJwt,
          refresh_token: 'mock-refresh-token',
          expires_at: exp,
          token_type: 'bearer',
          user: { id: userId, email: 'e2e-mock@nandhamusic.test', role: 'authenticated' },
        },
      ],
    )
    await page.reload()
    // The app treats the stored session as signed in (avatar in the
    // top bar) — if this never appears, the mock did not stick and
    // the sync assertions below would be meaningless.
    await expect(page.locator('.topbar__avatar').first()).toBeVisible({ timeout: 15000 })
    // The sign-in merge pushed the local playlist remotely. The merge
    // is a chain of sequential REST calls through the dev egress
    // proxy — allow 30s, not the 5s poll default.
    await expect
      .poll(() => syncRequests.some((r) => r.table === 'playlists' && r.method === 'POST'), {
        timeout: 30000,
      })
      .toBe(true)

    // Now add the track via the picker — the write-through must fire
    // a playlist_tracks write carrying the track's real uuid.
    await page.goto('/search')
    await page.locator('#main input[type="search"]').fill('Vaazhvinil')
    await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 30000 })
    await page.getByRole('button', { name: /More options/ }).first().click()
    await page.getByRole('menuitem', { name: 'Add to playlist' }).click()
    const dialog = page.getByRole('dialog', { name: /Add to playlist/ })
    await dialog.getByRole('button', { name: new RegExp(PLAYLIST_TITLE) }).click()
    await expect(page.getByText('Added to playlist')).toBeVisible()
    await expect
      .poll(() => syncRequests.some((r) => r.table === 'playlist_tracks' && r.method === 'POST'), {
        timeout: 30000,
      })
      .toBe(true)
    expect(playlistTracksPosts.some((body) => body.includes(trackUuid))).toBe(true)
  })
})

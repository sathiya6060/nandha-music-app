// E2E — listener flows (backlog item #8, 29 Nov 2026).
//
// Signed-in listener: sign up, sign in, like, create a playlist.
// Runs in the `listener` Playwright project against the deterministic
// mock backend (e2e/mock-backend.js) — no secrets, no skips. Live
// signed-in proof is the synthetic config, fail-loud without secrets.
import { test, expect, LISTENER } from './gate.js'
import { MOCK_TIGRIS_URL } from './mock-backend.js'
import { TRACK_TA, detectMode, dismissCookies } from './mode.js'
import { signIn, signOut, expectSignedInAs } from './auth.js'

// Sign in as the mock listener account (e2e/mock-backend.js).
async function signInAsListener(page) {
  await signIn(page, LISTENER)
  return LISTENER
}

// Create a playlist with this name on /playlists.
async function createPlaylist(page, name) {
  await page.goto('/playlists')
  await page.getByRole('button', { name: 'Create playlist' }).click()
  await page.locator('#new-playlist-name').fill(name)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
}

// Open the add-to-playlist picker from Search and return it.
async function openAddToPlaylistPicker(page) {
  await page.goto('/search')
  await page.locator('#main input[type="search"]').fill('Vaazhvinil')
  await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: /More options/ }).first().click()
  await page.getByRole('menuitem', { name: 'Add to playlist' }).click()
  return page.getByRole('dialog', { name: /Add to playlist/ })
}

// Save the track into a new playlist from the open picker.
async function savePickerAsNewPlaylist(picker, name) {
  await picker.getByRole('button', { name: 'New playlist' }).click()
  await picker.getByLabel('Playlist name').fill(name)
  await picker.getByRole('button', { name: 'Create and add' }).click()
}


test.beforeEach(async ({ page }) => {
  await detectMode(page)
  await dismissCookies(page)
})

test('sign up creates an account and signs in — or asks for email confirmation', async ({ page }) => {
  // Throwaway address: unique per run, never a real mailbox. If email
  // confirmation is enabled in the project, sign-up returns no
  // session and the test asserts the honest notice instead.
  const email = `e2e-listener-${Date.now()}@nandhamusic.test`
  const password = `E2e-test-${Date.now()}!`
  await page.goto('/login?mode=signup')
  await page.locator('#login-email').fill(email)
  await page.locator('#login-password').fill(password)
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  // Either a session was created (confirmation off) or the app says
  // confirmation is required — both are honest outcomes; anything
  // else (staying on the form with an error) fails below.
  await expectSignedInAs(page, email)
  // Self-cleanup: delete the throwaway account in the same test
  // (mock delete-account function answers { ok: true }).
  await page.goto('/profile')
  await page.getByRole('button', { name: 'Delete account', exact: true }).click()
  await page.getByRole('button', { name: 'Delete my account — this cannot be undone.' }).click()
  await expect(page.getByText('Account deleted.')).toBeVisible({ timeout: 30000 })
  await expect(page.getByRole('button', { name: /^Account:/ })).toHaveCount(0)
})

test('listener signs in with the test account', async ({ page }) => {
  const creds = await signInAsListener(page)
  await expectSignedInAs(page, creds.email)
  await expect(page).toHaveURL(/\/$/)
})

test('signing in upgrades the active guest preview to full-track playback', async ({ page }) => {
  const mintActions = []
  page.on('request', (request) => {
    if (!request.url().includes('/functions/v1/get-audio-url')) return
    try {
      mintActions.push(request.postDataJSON()?.action || 'full')
    } catch {
      mintActions.push('unknown')
    }
  })
  // Use the repository's tiny silent MP3 fixture so the test exercises
  // source selection without depending on the real audio object store.
  await page.route(`${MOCK_TIGRIS_URL}/**`, (route) =>
    route.fulfill({
      path: 'public/assets/vaazhvinil-orumurayenum.mp3',
      contentType: 'audio/mpeg',
    }),
  )

  await expect(page.getByRole('button', { name: TRACK_TA }).first()).toBeVisible({ timeout: 30000 })
  await page.getByRole('button', { name: TRACK_TA }).first().click()
  const audio = page.locator('audio').first()
  await expect.poll(() => audio.evaluate((element) => element.src), { timeout: 30000 }).toContain('/previews/')
  // Keep the short fixture from ending while the test navigates to sign-in.
  await audio.evaluate((element) => element.pause())

  // Use the in-app link (not page.goto) so the player provider remains
  // mounted and the regression covers its guest -> authenticated swap.
  await page.getByRole('link', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/login$/)
  await page.locator('#login-email').fill(LISTENER.email)
  await page.locator('#login-password').fill(LISTENER.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login$/, { timeout: 15000 })

  await expect.poll(() => mintActions, { timeout: 15000 }).toContain('full')
  await expect.poll(() => audio.evaluate((element) => element.src), { timeout: 15000 }).toContain('/audio/')
  expect(mintActions).toContain('preview')
  expect(mintActions.at(-1)).toBe('full')
  await expect(page.locator('.player-bar')).toContainText(TRACK_TA)
})

test('listener can like a track and see it in Liked Songs', async ({ page }) => {
  await signInAsListener(page)

  // Find the track on Search (TrackRow carries the like button).
  await page.goto('/search')
  await page.locator('#main input[type="search"]').fill('Vaazhvinil')
  const likeButton = page.getByRole('button', { name: `Like: ${TRACK_TA}` }).first()
  const likedButton = page.getByRole('button', { name: `Liked: ${TRACK_TA}` }).first()
  await expect(likeButton.or(likedButton)).toBeVisible({ timeout: 30000 })
  // Normalise: a previous interrupted run may have left the like in
  // place (likes sync to Supabase and merge back on sign-in).
  if (await likedButton.isVisible().catch(() => false)) {
    await likedButton.click()
    await expect(page.getByRole('button', { name: `Like: ${TRACK_TA}` }).first()).toBeVisible()
  }
  await page.getByRole('button', { name: `Like: ${TRACK_TA}` }).first().click()
  await expect(page.getByRole('button', { name: `Liked: ${TRACK_TA}` }).first()).toBeVisible()

  // Liked Songs shows it.
  await page.goto('/liked')
  await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 15000 })

  // Cleanup: unlike again, so the shared test account stays clean.
  await page.getByRole('button', { name: `Liked: ${TRACK_TA}` }).first().click()
  await expect(page.getByText(TRACK_TA)).toHaveCount(0)
  await expect(page.getByText('No liked songs yet')).toBeVisible()
})

test('listener can create a playlist and see it on /playlists', async ({ page }) => {
  await signInAsListener(page)

  // Unique name: sign-in merges remote playlists back into this
  // browser, so earlier runs' test playlists may still be listed.
  const name = `E2E Listener Playlist ${Date.now()}`
  await createPlaylist(page, name)
  await expect(page.getByText(name).first()).toBeVisible({ timeout: 15000 })

  // The playlist opens: title + an empty track list (adding tracks
  // needs the PR #3 picker — see the skipped tests below).
  await page.getByText(name).first().click()
  await expect(page.getByRole('heading', { name })).toBeVisible({ timeout: 15000 })
  await expect(page.getByText('0 songs')).toBeVisible()
  // No cleanup possible on main: there is no playlist-delete UI yet
  // (PR #3). The playlist lives in this test's fresh browser context
  // (gone at test end) plus a synced remote row on the throwaway
  // account — harmless, purged via the dashboard (docs/staging.md §5).
})

test('listener can sign out from the account menu', async ({ page }) => {
  const creds = await signInAsListener(page)
  await expectSignedInAs(page, creds.email)
  await signOut(page)
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
})

// --- Playlist CRUD (signed-in, mock backend) ------------------------
// Picker with "New playlist", rename / delete / remove / reorder —
// selectors match the shipped UI (see e2e/playlists.spec.js for the
// guest/localStorage variants of the same flows).
test.describe('playlist CRUD (signed-in)', () => {
  test('add-to-playlist picker offers "New playlist" and adds the track', async ({ page }) => {
    await signInAsListener(page)
    const name = `E2E Picker Playlist ${Date.now()}`
    const picker = await openAddToPlaylistPicker(page)
    await expect(picker).toBeVisible()
    await expect(picker.getByRole('button', { name: 'New playlist' })).toBeVisible()
    await savePickerAsNewPlaylist(picker, name)
    await expect(page.getByText('Added to playlist')).toBeVisible()
    await page.goto('/playlists')
    await page.getByText(name).first().click()
    await expect(page.getByText(TRACK_TA).first()).toBeVisible()
  })

  test('rename a user playlist', async ({ page }) => {
    await signInAsListener(page)
    const name = `E2E Rename Me ${Date.now()}`
    const renamed = `${name} (renamed)`
    await createPlaylist(page, name)
    await page.getByText(name).first().click()
    await page.getByRole('button', { name: 'Rename playlist' }).click()
    await page.getByLabel('Playlist name').fill(renamed)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('heading', { name: renamed })).toBeVisible()
    await page.goto('/playlists')
    await expect(page.getByText(renamed).first()).toBeVisible()
    await expect(page.getByText(name, { exact: true })).toHaveCount(0)
  })

  test('delete a user playlist', async ({ page }) => {
    await signInAsListener(page)
    const name = `E2E Delete Me ${Date.now()}`
    await createPlaylist(page, name)
    await expect(page.getByText(name).first()).toBeVisible()
    await page.getByText(name).first().click()
    await page.getByRole('button', { name: 'Delete playlist' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(page.getByText('Playlist deleted')).toBeVisible()
    await page.goto('/playlists')
    await expect(page.getByText(name)).toHaveCount(0)
  })

  test('remove a track from a user playlist', async ({ page }) => {
    await signInAsListener(page)
    const name = `E2E Remove Track ${Date.now()}`
    const picker = await openAddToPlaylistPicker(page)
    await savePickerAsNewPlaylist(picker, name)
    await expect(page.getByText('Added to playlist')).toBeVisible()
    await page.goto('/playlists')
    await page.getByText(name).first().click()
    await expect(page.getByText(TRACK_TA).first()).toBeVisible()
    await page.getByRole('button', { name: 'Remove from playlist' }).first().click()
    await expect(page.getByText('Removed from playlist')).toBeVisible()
    await expect(page.getByText('0 songs')).toBeVisible()
  })

  test('reorder tracks in a user playlist', async ({ page }) => {
    await signInAsListener(page)
    const name = `E2E Reorder ${Date.now()}`
    // Add Vaazhvinil, then Malaiyoram, via the picker.
    const picker = await openAddToPlaylistPicker(page)
    await savePickerAsNewPlaylist(picker, name)
    await expect(page.getByText('Added to playlist')).toBeVisible()
    await page.goto('/search')
    await page.locator('#main input[type="search"]').fill('Malaiyoram')
    await expect(page.getByText('மலையோரம் வீசிய காற்றே').first()).toBeVisible({ timeout: 30000 })
    await page.getByRole('button', { name: /More options/ }).first().click()
    await page.getByRole('menuitem', { name: 'Add to playlist' }).click()
    const dialog = page.getByRole('dialog', { name: /Add to playlist/ })
    await dialog.getByRole('button', { name: new RegExp(name) }).click()
    await expect(page.getByText('Added to playlist')).toBeVisible()
    // Detail: Vaazhvinil first; move it down and assert order flips.
    await page.goto('/playlists')
    await page.getByText(name).first().click()
    const titles = page.locator('.playlist-row .track-row__title-btn')
    await expect(titles.first()).toContainText(TRACK_TA)
    await page.getByRole('button', { name: /Move down/ }).first().click()
    await expect(page.getByText('Playlist order saved')).toBeVisible()
    await expect(titles.first()).toContainText('மலையோரம் வீசிய காற்றே')
  })
})

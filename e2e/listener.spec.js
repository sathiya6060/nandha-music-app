// E2E — listener flows (backlog item #8, 29 Nov 2026).
//
// Signed-in listener: sign up, sign in, like, create a playlist.
// Runs in the `listener` Playwright project only (see
// playwright.config.js). Credentials come from CI secrets via env vars
// (e2e/auth.js) — every test skips cleanly when they are absent, so CI
// stays green until docs/staging.md §5 is done. The sign-up test needs
// no secrets: it creates its own throwaway account and deletes it in
// the same test, so nothing leaks into the live backend.
//
// Backend note: these tests need the real Supabase backend (local runs
// use .env; CI runs have no backend, so everything here skips there
// until the staging project exists — see docs/staging.md).
import { test, expect } from '@playwright/test'
import { TRACK_TA, detectMode, dismissCookies } from './mode.js'
import {
  listenerCreds,
  signIn,
  signOut,
  expectSignedInAs,
  deleteAccountViaApi,
} from './auth.js'

// Skip reason shared by every test that needs the listener account.
const NO_LISTENER_CREDS =
  'needs E2E_LISTENER_EMAIL / E2E_LISTENER_PASSWORD (CI secrets — see docs/staging.md §5)'

// The playlist-CRUD tests below are skipped until PR #3 (item #3)
// merges — see the TODO on each test.
const TODO_PR3 =
  'TODO(item08): enable when PR #3 (playlist CRUD) merges — the picker, rename, delete, remove and reorder UI does not exist on main yet'

test.beforeEach(async ({ page }) => {
  await detectMode(page)
  await dismissCookies(page)
})

test('sign up creates an account and signs in — or asks for email confirmation', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — sign-up needs Supabase Auth')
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
  const notice = page.getByText('Check your email for the confirmation link, then sign in.')
  const signedIn = page.getByRole('button', { name: /^Account:/ })
  await expect(notice.or(signedIn)).toBeVisible({ timeout: 15000 })
  if (await notice.isVisible().catch(() => false)) {
    test.skip(true, 'email confirmation is enabled — the confirmation link cannot be clicked in E2E')
  }
  await expectSignedInAs(page, email)
  // Self-cleanup: delete the throwaway account in the same test, so
  // the live backend keeps no test accounts behind. The in-app delete
  // goes through the delete-account Edge Function — which allowlists
  // only the production origin (and localhost:5173 with
  // ALLOW_LOCAL_DEV), so from a preview origin the browser's CORS
  // preflight fails and the UI shows "Could not delete the account".
  // That is a known product gap (docs/staging.md §5), not a test bug:
  // when it happens, delete the same account through the API with the
  // same session token (page.request is not CORS-bound) and verify
  // the function answered { ok: true }.
  await page.goto('/profile')
  await page.getByRole('button', { name: 'Delete account', exact: true }).click()
  await page.getByRole('button', { name: 'Delete my account — this cannot be undone.' }).click()
  const deletedToast = page.getByText('Account deleted.')
  const deleteFailed = page.getByText('Could not delete the account. Try again later.')
  await expect(deletedToast.or(deleteFailed)).toBeVisible({ timeout: 30000 })
  if (await deleteFailed.isVisible().catch(() => false)) {
    test.info().annotations.push({
      type: 'note',
      description:
        'UI delete blocked by delete-account CORS from the preview origin; account removed via API cleanup (see docs/staging.md §5)',
    })
    expect(
      await deleteAccountViaApi(page),
      'API cleanup must delete the throwaway account',
    ).toBe(true)
    await signOut(page)
  } else {
    await expect(page).toHaveURL(/\/$/)
  }
  await expect(page.getByRole('button', { name: /^Account:/ })).toHaveCount(0)
})

test('listener signs in with the test account', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — sign-in needs Supabase Auth')
  const creds = listenerCreds()
  test.skip(!creds, NO_LISTENER_CREDS)
  await signIn(page, creds)
  await expectSignedInAs(page, creds.email)
  await expect(page).toHaveURL(/\/$/)
})

test('listener can like a track and see it in Liked Songs', async ({ page }) => {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — likes need the catalog')
  const creds = listenerCreds()
  test.skip(!creds, NO_LISTENER_CREDS)
  await signIn(page, creds)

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
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — playlists need the catalog')
  const creds = listenerCreds()
  test.skip(!creds, NO_LISTENER_CREDS)
  await signIn(page, creds)

  // Unique name: sign-in merges remote playlists back into this
  // browser, so earlier runs' test playlists may still be listed.
  const name = `E2E Listener Playlist ${Date.now()}`
  await page.goto('/playlists')
  await page.getByRole('button', { name: 'Create playlist' }).click()
  await page.locator('#new-playlist-name').fill(name)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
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
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — sign-out needs a session')
  const creds = listenerCreds()
  test.skip(!creds, NO_LISTENER_CREDS)
  await signIn(page, creds)
  await expectSignedInAs(page, creds.email)
  await signOut(page)
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
})

// --- Playlist CRUD (PR #3 spec) -------------------------------------
// The tests below are written against the #3 spec — picker with a
// "New playlist" option, rename / delete / remove / reorder — plus the
// current main behaviour (create form on /playlists, reorder buttons
// on user-playlist detail). None of the UI they drive exists on main
// yet: there is no add-to-playlist picker and no rename/delete/remove
// affordance, and a user playlist cannot gain tracks to reorder.
// They stay SKIPPED until PR #3 merges; enabling them means checking
// the selectors against the real #3 UI first (locale keys and
// aria-labels are the spec's, per the app's `${label}: ${title}`
// convention in TrackRow).
test.describe('playlist CRUD (PR #3)', () => {
  test('add-to-playlist picker offers "New playlist" and adds the track', async ({ page }) => {
    test.skip(true, TODO_PR3)
    const mode = await detectMode(page)
    test.skip(mode === 'unconfigured', 'no backend in CI')
    const creds = listenerCreds()
    test.skip(!creds, NO_LISTENER_CREDS)
    await signIn(page, creds)
    await page.goto('/search')
    await page.locator('#main input[type="search"]').fill('Vaazhvinil')
    await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 30000 })
    await page.getByRole('button', { name: `Add to playlist: ${TRACK_TA}` }).first().click()
    const picker = page.getByRole('dialog', { name: /add to playlist/i })
    await expect(picker).toBeVisible()
    await expect(picker.getByRole('button', { name: 'New playlist' })).toBeVisible()
    await picker.getByRole('button', { name: 'New playlist' }).click()
    await picker.locator('input[type="text"]').fill(`E2E Picker Playlist ${Date.now()}`)
    await picker.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(picker.getByText(TRACK_TA)).toBeVisible()
  })

  test('rename a user playlist', async ({ page }) => {
    test.skip(true, TODO_PR3)
    const mode = await detectMode(page)
    test.skip(mode === 'unconfigured', 'no backend in CI')
    const creds = listenerCreds()
    test.skip(!creds, NO_LISTENER_CREDS)
    await signIn(page, creds)
    const name = `E2E Rename Me ${Date.now()}`
    const renamed = `${name} (renamed)`
    await page.goto('/playlists')
    await page.getByRole('button', { name: 'Create playlist' }).click()
    await page.locator('#new-playlist-name').fill(name)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByText(name).first().click()
    await page.getByRole('button', { name: 'Rename' }).click()
    await page.locator('input[type="text"]').first().fill(renamed)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('heading', { name: renamed })).toBeVisible()
    await page.goto('/playlists')
    await expect(page.getByText(renamed).first()).toBeVisible()
    await expect(page.getByText(name)).toHaveCount(0)
  })

  test('delete a user playlist', async ({ page }) => {
    test.skip(true, TODO_PR3)
    const mode = await detectMode(page)
    test.skip(mode === 'unconfigured', 'no backend in CI')
    const creds = listenerCreds()
    test.skip(!creds, NO_LISTENER_CREDS)
    await signIn(page, creds)
    const name = `E2E Delete Me ${Date.now()}`
    await page.goto('/playlists')
    await page.getByRole('button', { name: 'Create playlist' }).click()
    await page.locator('#new-playlist-name').fill(name)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText(name).first()).toBeVisible()
    await page.getByText(name).first().click()
    await page.getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('button', { name: 'Delete', exact: true }).last().click()
    await page.goto('/playlists')
    await expect(page.getByText(name)).toHaveCount(0)
  })

  test('remove a track from a user playlist', async ({ page }) => {
    test.skip(true, TODO_PR3)
    const mode = await detectMode(page)
    test.skip(mode === 'unconfigured', 'no backend in CI')
    const creds = listenerCreds()
    test.skip(!creds, NO_LISTENER_CREDS)
    await signIn(page, creds)
    const name = `E2E Remove Track ${Date.now()}`
    await page.goto('/search')
    await page.locator('#main input[type="search"]').fill('Vaazhvinil')
    await expect(page.getByText(TRACK_TA).first()).toBeVisible({ timeout: 30000 })
    await page.getByRole('button', { name: `Add to playlist: ${TRACK_TA}` }).first().click()
    const picker = page.getByRole('dialog', { name: /add to playlist/i })
    await picker.getByRole('button', { name: 'New playlist' }).click()
    await picker.locator('input[type="text"]').fill(name)
    await picker.getByRole('button', { name: 'Save', exact: true }).click()
    await picker.getByRole('button', { name: 'Close' }).click()
    await page.goto('/playlists')
    await page.getByText(name).first().click()
    await expect(page.getByText(TRACK_TA).first()).toBeVisible()
    await page.getByRole('button', { name: `Remove from playlist: ${TRACK_TA}` }).click()
    await expect(page.getByText(TRACK_TA)).toHaveCount(0)
    await expect(page.getByText('0 songs')).toBeVisible()
  })

  test('reorder tracks in a user playlist', async ({ page }) => {
    test.skip(true, TODO_PR3)
    const mode = await detectMode(page)
    test.skip(mode === 'unconfigured', 'no backend in CI')
    const creds = listenerCreds()
    test.skip(!creds, NO_LISTENER_CREDS)
    await signIn(page, creds)
    // Needs two tracks in one playlist — only possible once the PR #3
    // picker exists (main has no way to add tracks to a playlist).
    // The reorder buttons themselves (Move up / Move down) already
    // exist on user-playlist detail on main.
    const name = `E2E Reorder ${Date.now()}`
    await page.goto('/playlists')
    await page.getByRole('button', { name: 'Create playlist' }).click()
    await page.locator('#new-playlist-name').fill(name)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await page.getByText(name).first().click()
    // TODO(item08): add Malaiyoram + Vaazhvinil via the picker, then
    // move the first track down and assert the DOM order flips.
    expect(true).toBe(true)
  })
})

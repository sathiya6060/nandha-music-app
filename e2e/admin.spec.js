// E2E — admin flows (backlog item #8, 29 Nov 2026).
//
// Admin: sign in, create/edit/publish/delete track, album, artist and
// curated playlist, change a listener's role (and revert it). Runs in
// the `admin` Playwright project only (see playwright.config.js).
// Credentials come from CI secrets via env vars (e2e/auth.js) — every
// test skips cleanly when they are absent, so CI stays green until
// docs/staging.md §5 is done.
//
// These tests write to the REAL backend (local runs use .env; CI runs
// have no backend, so everything here skips there until the staging
// project exists). Every test is self-cleaning: it deletes what it
// created (draft track, album, artist, playlist) and reverts the role
// change, so a passing run leaves the catalog exactly as it found it.
// Names are timestamped (`E2E ... <Date.now()>`) so a leftover from an
// interrupted run is identifiable in the admin list and never collides
// with a real row.
//
// The publish test briefly makes its test track public (between the
// Publish and Unpublish clicks) — that is the point of the test, and
// the window is seconds; the track is a silent-mp3 test row, deleted
// at the end of the same test.
import { test, expect } from '@playwright/test'
import { detectMode, dismissCookies } from './mode.js'
import {
  adminCreds,
  listenerCreds,
  signIn,
  expectSignedInAs,
} from './auth.js'

// Skip reason shared by every test that needs the admin account.
const NO_ADMIN_CREDS =
  'needs E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD (CI secrets — see docs/staging.md §5)'

// The silent mp3 the repo ships for the local audio fallback — a
// 4,413 B silent file, valid for the editor's audio validation and
// small enough to upload in tests.
const SILENT_MP3 = 'public/assets/vaazhvinil-orumurayenum.mp3'

test.beforeEach(async ({ page }) => {
  await detectMode(page)
  await dismissCookies(page)
})

async function signInAsAdmin(page) {
  const mode = await detectMode(page)
  test.skip(mode === 'unconfigured', 'no backend in CI — admin needs Supabase Auth')
  const creds = adminCreds()
  test.skip(!creds, NO_ADMIN_CREDS)
  await signIn(page, creds)
  return creds
}

/**
 * Confirm the admin delete dialog (role=alertdialog) and wait for the
 * row to go. The dialog body differs per list: tracks / artists /
 * playlists say "This cannot be undone.", albums state the impact on
 * their tracks — pass the expected body.
 */
async function confirmDelete(page, expectedBody = 'This cannot be undone.') {
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toBeVisible({ timeout: 15000 })
  await expect(dialog.getByText(expectedBody)).toBeVisible()
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(dialog).toHaveCount(0, { timeout: 15000 })
}

test('admin signs in and lands on the dashboard', async ({ page }) => {
  const creds = await signInAsAdmin(page)
  await expect(page).toHaveURL(/\/admin$/)
  await expectSignedInAs(page, creds.email)
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
})

test('admin creates a track draft, edits it, and deletes it', async ({ page }) => {
  await signInAsAdmin(page)
  const title = `E2E Test Track ${Date.now()}`
  const edited = `${title} (edited)`

  // Create: title + artist are the only required fields for a draft.
  await page.goto('/admin/tracks/new')
  await expect(page.getByRole('heading', { name: 'New Track' })).toBeVisible()
  await page.getByLabel('Title (Tamil)').fill(title)
  await page.getByLabel('Artist display name').fill('Nandha Music')
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('Saved · 1 row')).toBeVisible({ timeout: 30000 })
  // A new save navigates to the edit route for the saved row.
  await expect(page).toHaveURL(/\/admin\/tracks\/[^/]+\/edit$/)

  // It is listed as a draft.
  await page.goto('/admin/tracks')
  const row = page.locator('tr', { hasText: title }).first()
  await expect(row).toBeVisible({ timeout: 15000 })
  await expect(row.getByText('Draft')).toBeVisible()

  // Edit: rename via the row's Edit link, save again.
  await row.getByRole('link', { name: 'Edit' }).click()
  await expect(page).toHaveURL(/\/admin\/tracks\/[^/]+\/edit$/)
  await page.getByLabel('Title (Tamil)').fill(edited)
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('Saved · 1 row')).toBeVisible({ timeout: 30000 })

  // Delete: row Delete -> confirm dialog -> gone from the list.
  await page.goto('/admin/tracks')
  const editedRow = page.locator('tr', { hasText: edited }).first()
  await expect(editedRow).toBeVisible({ timeout: 15000 })
  await editedRow.getByRole('button', { name: 'Delete', exact: true }).click()
  await confirmDelete(page)
  await expect(page.getByText(edited)).toHaveCount(0)
})

test('admin publishes a track with audio, then unpublishes and deletes it', async ({ page }) => {
  await signInAsAdmin(page)
  const title = `E2E Publish Track ${Date.now()}`

  await page.goto('/admin/tracks/new')
  await page.getByLabel('Title (Tamil)').fill(title)
  await page.getByLabel('Artist display name').fill('Nandha Music')
  // Audio lives on the Media step (a tab in the step tablist); the
  // file input is hidden (the dropzone opens it), but setInputFiles
  // works on it directly.
  await page.getByRole('tab', { name: 'Media' }).click()
  await page.getByLabel('Audio file (MP3)').setInputFiles(SILENT_MP3)
  await expect(page.locator('.track-editor__file-name', { hasText: 'vaazhvinil-orumurayenum.mp3' })).toBeVisible({ timeout: 15000 })

  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByText('Saved · 1 row')).toBeVisible({ timeout: 30000 })

  // Published: the admin list shows the Published badge. (The track
  // is publicly visible from here until the Unpublish below — seconds.)
  await page.goto('/admin/tracks')
  const row = page.locator('tr', { hasText: title }).first()
  await expect(row).toBeVisible({ timeout: 15000 })
  await expect(row.getByText('Published')).toBeVisible()

  // Unpublish, then delete — the catalog is back to its prior state.
  // (The uploaded silent mp3 stays as an orphan object in the private
  // audio bucket; deleteTrack does not remove Storage objects.)
  await row.getByRole('button', { name: 'Unpublish' }).click()
  await expect(page.getByText(`“${title}” unpublished.`)).toBeVisible({ timeout: 30000 })
  await page.goto('/admin/tracks')
  const unpublishedRow = page.locator('tr', { hasText: title }).first()
  await expect(unpublishedRow).toBeVisible({ timeout: 15000 })
  await unpublishedRow.getByRole('button', { name: 'Delete', exact: true }).click()
  await confirmDelete(page)
  await expect(page.getByText(title)).toHaveCount(0)
})

test('admin creates and deletes an album', async ({ page }) => {
  await signInAsAdmin(page)
  const title = `E2E Test Album ${Date.now()}`

  await page.goto('/admin/albums')
  await page.getByRole('button', { name: 'New Album' }).click()
  await page.locator('form.admin-form').getByLabel('Title (Tamil)').fill(title)
  await page.getByRole('button', { name: 'Save Album' }).click()
  await expect(page.getByText('Saved.')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('tr', { hasText: title }).first()).toBeVisible({ timeout: 15000 })

  const row = page.locator('tr', { hasText: title }).first()
  await row.getByRole('button', { name: 'Delete', exact: true }).click()
  await confirmDelete(page, 'The 0 track(s) in this album will stay published but lose their album link.')
  await expect(page.getByText(title)).toHaveCount(0)
})

test('admin creates and deletes an artist', async ({ page }) => {
  await signInAsAdmin(page)
  const name = `E2E Test Artist ${Date.now()}`

  await page.goto('/admin/artists')
  await page.getByRole('button', { name: 'New Artist' }).click()
  await page.locator('form.admin-form').getByLabel('Name (English)').fill(name)
  await page.getByRole('button', { name: 'Save Artist' }).click()
  await expect(page.getByText('Saved.')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('tr', { hasText: name }).first()).toBeVisible({ timeout: 15000 })

  const row = page.locator('tr', { hasText: name }).first()
  await row.getByRole('button', { name: 'Delete', exact: true }).click()
  await confirmDelete(page)
  await expect(page.getByText(name)).toHaveCount(0)
})

test('admin creates and deletes a curated playlist', async ({ page }) => {
  await signInAsAdmin(page)
  const name = `E2E Test Playlist ${Date.now()}`

  await page.goto('/admin/playlists')
  await page.getByRole('button', { name: 'New Playlist' }).click()
  await page.locator('form.admin-form').getByLabel('Title').fill(name)
  await page.getByRole('button', { name: 'Save Playlist' }).click()
  await expect(page.getByText('Saved.')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('tr', { hasText: name }).first()).toBeVisible({ timeout: 15000 })

  const row = page.locator('tr', { hasText: name }).first()
  await row.getByRole('button', { name: 'Delete', exact: true }).click()
  await confirmDelete(page)
  await expect(page.getByText(name)).toHaveCount(0)
})

test('admin changes a listener role to artist and reverts it', async ({ page }) => {
  const creds = await signInAsAdmin(page)
  const listener = listenerCreds()
  test.skip(
    !listener,
    'needs E2E_LISTENER_EMAIL too — the role change target is the listener test account (docs/staging.md §5)',
  )
  // Never change the admin's own role in a test.
  test.skip(
    listener.email.toLowerCase() === creds.email.toLowerCase(),
    'listener and admin test accounts must differ',
  )

  await page.goto('/admin/users')
  await page.getByLabel('Search by email or name…').fill(listener.email)
  const row = page.locator('tr', { hasText: listener.email }).first()
  await expect(row).toBeVisible({ timeout: 15000 })
  const roleSelect = row.getByLabel(`Role — ${listener.email}`)
  await expect(roleSelect).toHaveValue('listener')

  await roleSelect.selectOption('artist')
  await expect(page.getByText(`User updated — ${listener.email}.`)).toBeVisible({ timeout: 15000 })
  await expect(roleSelect).toHaveValue('artist')

  // Revert in the same test — the account keeps its listener role.
  await roleSelect.selectOption('listener')
  await expect(page.getByText(`User updated — ${listener.email}.`)).toBeVisible({ timeout: 15000 })
  await expect(roleSelect).toHaveValue('listener')
})

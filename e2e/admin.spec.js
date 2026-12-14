// E2E — admin flows (backlog item #8, 29 Nov 2026).
//
// Admin: sign in, create/edit/publish/delete track, album, artist and
// curated playlist, change a listener's role (and revert it). Runs in
// the `admin` Playwright project against the deterministic mock
// backend (e2e/mock-backend.js) — the in-memory DB actually mutates,
// so create/edit/delete assertions are real, with no secrets and no
// skips. Every test is still self-cleaning (deletes what it created,
// reverts the role change).
import { test, expect, ADMIN, LISTENER } from './gate.js'
import { detectMode, dismissCookies } from './mode.js'
import { signIn } from './auth.js'

// The silent mp3 the repo ships for the local audio fallback — a
// 4,413 B silent file, valid for the editor's audio validation and
// small enough to upload in tests.
const SILENT_MP3 = 'public/assets/vaazhvinil-orumurayenum.mp3'

test.beforeEach(async ({ page }) => {
  await detectMode(page)
  await dismissCookies(page)
})

async function signInAsAdmin(page) {
  await signIn(page, ADMIN)
  // The app may land on / first and then redirect to /admin once the
  // admin role resolves. Wait for that redirect to finish, otherwise a
  // following page.goto() races it and the test ends on the Dashboard.
  await expect(page).toHaveURL(/\/admin(\/|$)/, { timeout: 30000 })
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30000 })
  return ADMIN
}

async function openAdminList(page, listPath, heading) {
  await page.getByRole('navigation', { name: 'Dashboard' }).getByRole('link', { name: heading, exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`${listPath}/?$`))
  await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible({ timeout: 15000 })
}

async function openTracksList(page) {
  await openAdminList(page, '/admin/tracks', 'Tracks')
}

async function openNewTrackForm(page) {
  await page.locator('.admin-page-head').getByRole('link', { name: 'New Track', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/tracks\/new$/)
  await expect(page.getByRole('heading', { name: 'New Track', exact: true })).toBeVisible()
}

async function expectDashboardTrackStatus(page, title, status) {
  await page.getByRole('navigation', { name: 'Dashboard' }).getByRole('link', { name: 'Dashboard', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/?$/)
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  const topTracks = page.locator('section[aria-labelledby="admin-top-tracks"]')
  await expect(topTracks.getByRole('heading', { name: 'Top 5 tracks' })).toBeVisible()
  const row = topTracks.locator('tbody tr', { hasText: title }).first()
  await expect(row).toBeVisible()
  await expect(row.getByText(status, { exact: true })).toBeVisible()
}

/**
 * Confirm the admin delete dialog (role=alertdialog) and wait for the
 * row to go. The dialog body differs per list: tracks / artists /
 * playlists say "This cannot be undone.", albums state the impact on
 * their tracks — pass the expected body.
 */
async function confirmDelete(page, expectedBody = 'This cannot be undone.', name = '') {
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toBeVisible({ timeout: 15000 })
  await expect(dialog.getByText(expectedBody)).toBeVisible()
  // Type-to-confirm dialogs (album delete): fill the exact name.
  const confirmInput = dialog.getByRole('textbox')
  if (name && (await confirmInput.count())) await confirmInput.fill(name)
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(dialog).toHaveCount(0, { timeout: 15000 })
}

// Fill the two required fields on the new-track form (the form must
// already be open — the caller does the goto and any heading assert).
async function fillTrackTitleAndArtist(page, title) {
  await page.getByLabel('Title (Tamil)').fill(title)
  await page.getByLabel('Artist display name').fill('Nandha Music')
}

// Create a named row (album / artist / curated playlist) from its
// admin list page, then delete it again — the catalog is back to its
// prior state. The three create-and-delete tests share this flow;
// only the list page, button/label names and the delete-dialog body
// differ.
async function createAndDeleteNamedRow(
  page,
  { listPath, listHeading, newButton, label, saveButton, name, deleteBody },
) {
  await openAdminList(page, listPath, listHeading)
  await page.getByRole('button', { name: newButton }).click()
  await page.locator('form.admin-form').getByLabel(label).fill(name)
  const artistSelect = page.locator('form.admin-form select')
  if (await artistSelect.count()) {
    await artistSelect.first().selectOption({ index: 1 })
  }
  await page.getByRole('button', { name: saveButton }).click()
  await expect(page.getByText('Saved.')).toBeVisible({ timeout: 30000 })
  await deleteRowByName(page, name, deleteBody)
}

// Delete the admin-list row for this name and assert it is gone.
// The row must already be on the current list page; the 'Saved.'
// assertion (when a create just happened) stays in the caller.
async function deleteRowByName(page, name, expectedBody = 'This cannot be undone.') {
  const row = page.locator('tr', { hasText: name }).first()
  await expect(row).toBeVisible({ timeout: 15000 })
  await row.getByRole('button', { name: 'Delete', exact: true }).click()
  await confirmDelete(page, expectedBody, name)
  await expect(page.getByText(name)).toHaveCount(0)
}

test('admin signs in and lands on the dashboard', async ({ page }) => {
  await signInAsAdmin(page)
  await expect(page).toHaveURL(/\/admin$/)
  await expect(page.locator('.admin-shell')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
})

test('admin creates a track draft, edits it, and deletes it', async ({ page }) => {
  await signInAsAdmin(page)
  const title = `E2E Test Track ${Date.now()}`
  const edited = `${title} (edited)`

  // Create: title + artist are the only required fields for a draft.
  await openNewTrackForm(page)
  await fillTrackTitleAndArtist(page, title)
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('Saved · 1 row')).toBeVisible({ timeout: 30000 })
  await expect(page).toHaveURL(/\/admin\/tracks\/[^/]+\/edit$/)
  await expectDashboardTrackStatus(page, title, 'Draft')

  // It is listed as a draft on the Tracks page.
  await openTracksList(page)
  const row = page.locator('.admin-content .admin-page tr', { hasText: title }).first()
  await expect(row).toBeVisible({ timeout: 15000 })
  await expect(row.getByText('Draft')).toBeVisible()

  // Edit: rename via the row's Edit link, save again.
  await row.getByRole('link', { name: 'Edit' }).click()
  await expect(page).toHaveURL(/\/admin\/tracks\/[^/]+\/edit$/)
  await page.getByLabel('Title (Tamil)').fill(edited)
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('Saved · 1 row')).toBeVisible({ timeout: 30000 })

  // Delete: row Delete -> confirm dialog -> gone from the list.
  await openTracksList(page)
  await deleteRowByName(page, edited)
})

test('admin publishes a track with audio, then unpublishes and deletes it', async ({ page }) => {
  await signInAsAdmin(page)
  const title = `E2E Publish Track ${Date.now()}`

  await openNewTrackForm(page)
  await fillTrackTitleAndArtist(page, title)
  // Audio lives on the Media step (a tab in the step tablist); the
  // file input is hidden (the dropzone opens it), but setInputFiles
  // works on it directly.
  await page.getByRole('tab', { name: 'Media' }).click()
  await page.locator('input[type="file"][accept*="audio"]').setInputFiles(SILENT_MP3)
  await expect(page.locator('.track-editor__file-name', { hasText: 'vaazhvinil-orumurayenum.mp3' })).toBeVisible({ timeout: 15000 })

  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByText('Saved · 1 row')).toBeVisible({ timeout: 30000 })
  await expectDashboardTrackStatus(page, title, 'Published')

  // Published: the admin list shows the Published badge. (The track
  // is publicly visible from here until the Unpublish below — seconds.)
  await openTracksList(page)
  const row = page.locator('.admin-content .admin-page tr', { hasText: title }).first()
  await expect(row).toBeVisible({ timeout: 15000 })
  await expect(row.getByText('Published')).toBeVisible()

  // Unpublish, then delete — the catalog is back to its prior state.
  // (The uploaded silent mp3 stays as an orphan object in the private
  // audio bucket; deleteTrack does not remove Storage objects.)
  await row.getByRole('button', { name: 'Unpublish' }).click()
  await expect(page.getByText(`“${title}” unpublished.`)).toBeVisible({ timeout: 30000 })
  await openTracksList(page)
  await deleteRowByName(page, title)
})

test('admin creates and deletes an album', async ({ page }) => {
  await signInAsAdmin(page)
  await createAndDeleteNamedRow(page, {
    listPath: '/admin/albums',
    listHeading: 'Albums',
    newButton: 'New Album',
    label: 'Title (Tamil)',
    saveButton: 'Save Album',
    name: `E2E Test Album ${Date.now()}`,
    deleteBody: 'The 0 track(s) in this album will stay published but lose their album link.',
  })
})

test('admin creates and deletes an artist', async ({ page }) => {
  await signInAsAdmin(page)
  await createAndDeleteNamedRow(page, {
    listPath: '/admin/artists',
    listHeading: 'Artists',
    newButton: 'New Artist',
    label: 'Name (English)',
    saveButton: 'Save Artist',
    name: `E2E Test Artist ${Date.now()}`,
  })
})

test('admin creates and deletes a curated playlist', async ({ page }) => {
  await signInAsAdmin(page)
  await createAndDeleteNamedRow(page, {
    listPath: '/admin/playlists',
    listHeading: 'Playlists',
    newButton: 'New Playlist',
    label: 'Title',
    saveButton: 'Save Playlist',
    name: `E2E Test Playlist ${Date.now()}`,
  })
})

test('admin changes a listener role to artist and reverts it', async ({ page }) => {
  await signInAsAdmin(page)
  const listener = LISTENER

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

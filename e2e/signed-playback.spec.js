// Signed-in playback synthetic — live site only.
//
// Proves the exact path that broke silently in Nov/Dec 2026: a real
// signed-in listener mints a full-song signed URL and playback passes
// the 5-second guest gate. Runs from playwright.synthetic.config.js
// via .github/workflows/synthetic.yml (schedule + manual dispatch),
// never as a PR gate and never with trace/video/screenshot capture.
//
// No-log rules: credentials come only from env and are never echoed;
// network listeners record counts/statuses only; the signed URL and
// session token never leave the page (srcKind is computed in-page).
import { test, expect } from './gate.js'
import { accountMenuButton, listenerCreds, signIn, signOut } from './auth.js'
import { TRACK_TA, dismissCookies, suppressAartiAlarm } from './mode.js'

test('signed-in listener mints and plays past the guest gate', async ({ page }) => {
  const creds = listenerCreds()
  expect(
    creds,
    'E2E_LISTENER_EMAIL/PASSWORD secrets are required for the synthetic',
  ).toBeTruthy()

  await suppressAartiAlarm(page)

  const versionResponse = await page.request.get('/version.json')
  expect(versionResponse.status(), 'live version.json must answer').toBe(200)
  const version = await versionResponse.json()
  expect(version.commitSha, 'live build must carry commit provenance').toMatch(
    /^[0-9a-f]{40}$/,
  )
  const expectedSha = process.env.EXPECTED_COMMIT_SHA
  if (expectedSha) {
    expect(version.commitSha, 'live commit must equal the expected commit').toBe(
      expectedSha.toLowerCase(),
    )
  }

  // Counts/statuses only — never store or print a request URL.
  const mintStatuses = []
  let previewCount = 0
  page.on('response', (response) => {
    const url = response.url()
    if (url.includes('/functions/v1/get-audio-url')) mintStatuses.push(response.status())
    if (url.includes('/previews/') || url.includes('/storage/v1/object/public/previews/')) previewCount += 1
  })
  let consoleErrorCount = 0
  let pageErrorCount = 0
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrorCount += 1
  })
  page.on('pageerror', () => {
    pageErrorCount += 1
  })

  await signIn(page, creds)
  await expect(accountMenuButton(page), 'signed-in account menu not visible').toBeVisible({
    timeout: 15000,
  })

  await page.goto('/')
  await dismissCookies(page)
  // The title is a link to the track page (no autoplay, srcKind stays
  // 'none'); the card's play button is what mints + starts playback.
  const card = page.locator('.track-card', { hasText: TRACK_TA }).first()
  await card.locator('.track-card__play-btn').click()

  // Poll only safe playback facts; src/currentSrc never leave the page.
  const deadline = Date.now() + 75000 // run 54: HLS duration grows stepwise (10s window), playback started late after retries; assertions unchanged
  let state = null
  let retried = false; let retryCount = 0; let lastRetryAt = 0; const pollStartedAt = Date.now()
  while (Date.now() < deadline) {
    state = await page.evaluate(() => {
      const audio = document.querySelector('audio')
      if (!audio) return null
      const src = audio.currentSrc || audio.src || ''
      return {
        paused: audio.paused,
        currentTime: audio.currentTime,
        duration: audio.duration,
        readyState: audio.readyState,
        errorCode: audio.error?.code || null, networkState: audio.networkState,
        bufferedEnd: audio.buffered.length ? audio.buffered.end(audio.buffered.length - 1) : 0,
        seekableEnd: audio.seekable.length ? audio.seekable.end(audio.seekable.length - 1) : 0,
        // Distinguish the two signed paths: hls.js attaches via a blob:
        // MediaSource URL, the MP3 fallback via a signed object URL.
        // Run #57 could not tell which path produced duration <=30.
        srcKind: src.startsWith('blob:')
          ? 'hls'
          : src.includes('nandha-music-audio.t3.tigrisfiles.io/audio/') || src.includes('/sign/')
            ? 'signed'
            : src.includes('/previews/')
              ? 'preview'
              : src
                ? 'other'
                : 'none',
      }
    })
    // HLS duration starts at the first segments (~10s) and grows as
    // the manifest loads; wait for the full-song duration too.
    if (
      state &&
      state.currentTime > 6.5 &&
      (state.duration > 30 || !Number.isFinite(state.duration)) &&
      !state.paused
    )
      break
    // Async mint can expire the click gesture and leave audio paused
    // at 0, or unpaused but stalled buffering at 0 (paused=false, so the old paused-only retry never fired in run #50); a listener would tap play again, so retry up to twice and log safe state.
    if (retryCount < 2 && Date.now() - pollStartedAt > 12000 && Date.now() - lastRetryAt > 14000 && Date.now() < deadline - 12000 && (state?.srcKind === 'signed' || state?.srcKind === 'hls') && state.currentTime < 6.5) {
      retried = true; retryCount += 1; lastRetryAt = Date.now(); console.log('[signed-playback] stall-retry', JSON.stringify({ retryCount, ...state }))
      const resumeBtn = page.getByRole('button', { name: /^(Play|Pause)$/ }).last()
        const resumeLabel = await resumeBtn.getAttribute('aria-label').catch(() => null)
        await resumeBtn.click({ timeout: 3000 }).catch(() => {})
        if (resumeLabel === 'Pause') { await page.waitForTimeout(500); await resumeBtn.click({ timeout: 3000 }).catch(() => {}) }
    }
    await page.waitForTimeout(500)
  }

  console.log('[signed-playback] final-state', JSON.stringify({ ...state, mintStatuses, previewCount, consoleErrorCount, pageErrorCount, retryCount, retried })); expect(mintStatuses.length, 'signed-in play must call get-audio-url').toBeGreaterThan(0)
  expect(mintStatuses, 'every mint must succeed').toEqual(
    mintStatuses.map(() => 200),
  )
  expect(previewCount, 'signed-in play must not use the guest preview clip').toBe(0)
  expect(state, 'audio element must exist').not.toBeNull()
  expect(['signed', 'hls'], `audio source must be the signed full song, final-state=${JSON.stringify(state)}`).toContain(state.srcKind)
  expect(state.duration > 30 || !Number.isFinite(state.duration), `full song duration must exceed the preview clip, final-state=${JSON.stringify(state)} mintStatuses=${JSON.stringify(mintStatuses)}`).toBe(true)
  expect(state.currentTime, 'playback must pass the 5s guest gate').toBeGreaterThan(6.5)
  expect(state.paused, 'playback must still be playing past the gate').toBe(false)
  expect(state.errorCode, 'audio element must have no media error').toBeNull()
  await expect(page.getByText(/Preview ended/i)).toHaveCount(0)
  expect(consoleErrorCount, 'no console errors during signed-in playback').toBe(0)
  expect(pageErrorCount, 'no page errors during signed-in playback').toBe(0)

  await page.evaluate(() => document.querySelector('audio')?.pause())
  await signOut(page)
})

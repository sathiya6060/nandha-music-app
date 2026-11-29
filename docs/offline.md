# Offline downloads (item 19)

Pinned-track downloads, the storage meter, pin expiry, and
background sync for queued plays. Free tier only; no new service.

## What a pin is

Pinning downloads a track's audio bytes into the Cache API
(`nandha-audio-v2`) under a **stable same-origin key**
`/pinned-audio/<trackId>.mp3` (`pinnedAudioKey` in `src/lib/pwa.js`).
The key is stable because the playable URL is a **signed URL that
changes on every mint** (300 s expiry) and can never be the key.

- Pin flow: `PinButton` resolves the playable URL first
  (`resolvePlayableUrl` — signed for real tracks), then
  `cachePinnedTrack(track, { playableUrl })` fetches the bytes and
  stores them. Max **50 pins**, LRU; the currently playing track is
  never evicted.
- The silent mp3 (`public/assets/vaazhvinil-orumurayenum.mp3`) is
  never pinned: a pin always stores the track's own resolved audio,
  and `cachePinnedTrack` refuses tracks with no audio.
- Admin-only content cannot be pinned: pins are created from the
  public track pages only, and only for published tracks the
  catalog serves.

## The signed-in gate (the important part)

A pin is a **full song on the device**. Two gates enforce that a
guest never gets it:

1. **Pinning** — `PinButton` checks `useAuth()`. A guest tap shows
   "Sign in to download songs for offline listening" and downloads
   nothing. Guests keep the 5 s preview.
2. **Playback** — `getPinnedAudioBlobUrl(track, { isSignedIn })`
   is **fail-closed**: `isSignedIn` must be explicitly `true`.
   `PlayerContext` passes `!guestRef.current` at both pinned
   call sites (offline branch in `attachSrc`, error fallback).
   A signed-out read returns `null` and **does not delete the pin**
   — signing back in restores playback.

The guest 5 s clamp (`guestGate.js`) still applies to every
non-pinned playback path, so a guest can never hear past 5 s of a
full song, pinned or not.

## Playing a pin when the catalog cannot load

Library renders a pinned track from its pin metadata (title +
track id) when the catalog row never arrives — offline, the
catalog fetch fails, so the row is a synthetic object with no
audio URL. The player used to reject that object at the
`isPlayable` gate before the pinned blob was ever tried, so
tapping a pinned song offline did nothing. The fix (item 19,
29 Nov 2026):

- The synthetic fallback carries `pinnedOffline: true`.
- `canPlayOfflinePinned(track)` (`PlayerContext`) is true only
  when the browser is offline AND the track carries that flag.
  `loadTrackAt` and `playPause` skip the `isPlayable` gate for
  it — the blob lookup in `attachSrc` is the real check, and
  the signed-in gate inside `getPinnedAudioBlobUrl` still
  applies, so a guest offline still gets nothing (the mint
  fails with no network). While online the flag does nothing:
  a catalog-less pin stays unplayable, as before.
- Unit-tested in `playerPinOffline.test.js` (signed-in offline
  plays the blob, guest offline gets no blob, online stays
  blocked) and e2e-proven in `e2e/offline.spec.js`, which
  deliberately does not wait for the catalog.

## Cold-load race: the first-second tap

On a cold page load the session is still restoring, so a
signed-in user briefly looks like a guest (`user` is null until
`getSession` lands). A pinned tap in that window used to be
refused by the blob gate — the player showed the track but
attached no audio, and the tap was lost (reproduced in e2e:
`audio.src` stayed empty with the pin present in the cache).
`attachSrc` now waits for auth to settle (max 5 s, 100 ms
polls) before deciding the offline blob gate. Fail-closed: on
timeout it proceeds with the current guest state, exactly as
before — the user taps again and it plays. Proved by
`e2e/offline.spec.js` test 1, which taps immediately after the
pinned row appears on a freshly loaded page.

## Expiry — 7 days

A pin lives **7 days from the moment it was downloaded**
(`PIN_TTL_MS` in `src/lib/offline.js`). This is the expiry of the
**stored bytes**, not of the signed URL used to fetch them (that
lives 300 s — the bytes are fetched once, then the URL is
irrelevant until the next download).

- While **online**, playing a track always re-mints a fresh signed
  URL; the pin is only used when the network is unavailable.
- On read (`getPinnedAudioBlobUrl`) and on list
  (`getPinnedTracks`), an expired pin's bytes are **deleted** and
  the entry moves to the **expired list**
  (`nandha-pinned-expired`, max 50, newest first) instead of
  vanishing silently.
- Library shows an **"Expired downloads"** section with a
  **Download again** button (the same signed-in-gated PinButton)
  and a Remove button. Re-downloading clears the expired entry.

## Storage meter

`OfflineStorage` (`src/components/OfflineStorage.jsx`) renders in
Library's pinned section and in Settings:

- **Used vs quota** from `navigator.storage.estimate()` — the
  origin-wide usage (all caches + storage), with a meter bar.
  Unsupported browsers show "Storage usage is unavailable".
- **Downloads total** — per-track sizes from the cache
  (`getPinnedSizes`: `content-length` header, else the blob size)
  summed in the meter; each Library pinned row shows its own size.
- **Queued plays** — the number of plays still waiting to sync.
- **Remove-all** (two-tap confirm) via `clearAudioCache()`;
  per-track remove via the row's unpin button.

## Background sync for queued plays

Play counts are recorded with `recordPlay()` into a **durable
queue** (`nandha-play-queue-v1` in localStorage,
`src/lib/playSync.js`; in-memory fallback when localStorage is
unavailable, e.g. node tests). `flushPlays()` (`src/lib/cache.js`)
drains it into `play_events` (slugs resolved to DB uuids, plays
attributed to the signed-in user when there is one).

Flush triggers, in order:

1. **Promptly** after a play is counted (30 s threshold / track
   end), and every 5 min, and on tab hide/close (existing).
2. **Background Sync** — `registerPlaySync()` (armed on the first
   recorded play) registers the `nandha-play-flush` sync tag when
   the browser has `SyncManager`. The service worker's `sync`
   handler (`public/sw.js`) posts `nandha-flush-plays` to the page,
   which `registerServiceWorker()` forwards to `flushPlays()`.
   The worker cannot insert into Supabase itself (the session
   lives in the page).
3. **`online` fallback** — when SyncManager is missing or
   registration fails, a window `online` listener flushes.
4. **App launch** — `App.jsx` calls `flushPlays()` on mount, so a
   queue left by a closed tab drains on the next visit.

Flush outcomes:

- **Success** — the attempted entries are dropped (cut off at
  their `queuedAt`, so a play recorded mid-flush survives).
- **Transient failure** (offline, 5xx) — entries stay queued for
  the next attempt. Nothing is double-counted: a count lives in
  exactly one place.
- **Auth rejection** (HTTP 401/403 or Postgres `42501`) — the
  rows are **dropped, never retried**. A guest's plays have no
  `play_events` INSERT grant, so retrying them would loop forever.
- **Unresolvable rows** (local-only track) — dropped, as before.
- **No Supabase configured** — the queue is dropped (parity with
  the old in-memory buffer, which was also dropped).

## Service worker — M8 fix (item 19)

The old worker cached **authed REST responses** with **no cap**:

- `sw.js` now **never caches a response to a request carrying an
  `Authorization` header** (per-user responses must not be stored
  under a shared URL), and the API cache is **capped at 50
  entries** (oldest first). In practice the Supabase client sends
  `Authorization` on every request, so the 5-minute API fallback
  now rarely serves — the offline fallback for catalog reads is
  the app's honest error state, and offline playback is the
  pinned-audio path. That is the safe trade-off; the alternative
  (caching per-user responses) leaks data between sessions on a
  shared device.

## Tests

- Unit: `src/lib/__tests__/offline.test.js` (pin/meter/expiry
  logic), `playSync.test.js` (durable queue, Background Sync
  registration + `online` fallback), `cache.test.js`
  (flush drops on success/auth/unresolvable, keeps on transient
  failure), `pwa.test.js` (pin/read/expiry/sizes), `pinButton.test.js`
  + `offlineStorage.test.js` (guest gate, meter, two-tap remove-all),
  `playerPinOffline.test.js` (real PlayerProvider: signed-in plays
  the pinned blob offline, guest falls through to the mint).
- E2E: `e2e/offline.spec.js` (Playwright, backend mode only —
  skips in CI/unconfigured). Seeds a signed-in session (a fake
  Supabase session in localStorage, far-future expiry — no real
  credentials) and a pin (synthesized 10 s WAV bytes in the Cache
  API + meta, the same shape `cachePinnedTrack` writes), then
  proves: (1) the pinned track plays while offline — the `<audio>`
  src is a `blob:` URL and `currentTime` advances; (2) an 8-day-old
  pin shows "Expired downloads" + "Download again" and no playable
  row; (3) plays queued while offline flush on reconnect — the
  `tracks` lookup and `play_events` insert are intercepted at the
  REST boundary, the queue drains and the insert is observed (the
  service worker is unregistered + registration stubbed for that
  test, so the interception sees the page's fetches directly).
- Locales: the 13 item-19 keys (`player.pinSignIn` + 12
  `offline.*`) exist in en/ta/hi — the i18n parity test enforces
  this; Tamil/Hindi values were translated from the existing
  pin/sign-in vocabulary in those files.

## What still needs a live check (morning)

- Real offline playback with a **signed-in** account on a phone:
  pin a track, go offline (airplane mode), press play in Library.
  The e2e suite proves the wiring with a seeded pin, but only a
  real device proves the signed-URL → bytes → blob → audio chain
  with real credentials.
- Real Background Sync on a phone: record plays offline, close
  the tab, reconnect, confirm `play_events` grows. The e2e suite
  proves the app-launch flush; the SyncManager path needs a
  device with a registered service worker (the `online`-event
  fallback is unit-tested in `playSync.test.js`).
- `navigator.storage.estimate()` quota on iOS Safari (it reports
  estimates differently; the meter degrades to "unavailable"
  rather than crashing).

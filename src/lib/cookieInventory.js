// Audited storage inventory (item 15, 29 Nov 2026).
//
// Every key the app actually sets, audited from the code — NOT a
// generic cookie list. The /cookies page renders from this module,
// and src/lib/__tests__/cookieInventory.test.js asserts that every
// literal key below appears in the app's own source (outside this
// file and the tests), so the page cannot drift from reality when a
// key is renamed or removed.
//
// Entries are one line each via the builders below, so the repeated
// `storage` / `purpose` / `setBy` property names of the old
// object-literal form do not dominate the file — the data is
// unchanged, only the repetition is gone.
//
// Storage kinds:
// - localStorage: the app's only persistent store. It sets NO HTTP
//   cookies of its own (grep document.cookie → nothing).
// - sessionStorage: two short-lived keys used only around an automatic
//   app-update reload (src/lib/pwa.js). Cleared when the tab closes.
//   (P1-18, 10 Dec 2026: the page used to say "no sessionStorage",
//   which was false.)
// - pattern: a key whose exact name is built at runtime by a library
//   (Supabase Auth) — the shape is fixed, the project ref varies.
//   `codeRef` names where the shape comes from.
// - Cache API: the service worker's offline caches (public/sw.js) —
//   not cookies, not localStorage, but listed here because users ask
//   "what is stored on my device?" and these are the honest answer.

// localStorage entry. `extra` carries `pattern` + `codeRef` for
// runtime-built keys.
function ls(key, purpose, setBy, extra = {}) {
  return { key, storage: 'localStorage', purpose, setBy, ...extra }
}

// sessionStorage entry (cleared when the tab closes).
function ss(key, purpose, setBy) {
  return { key, storage: 'sessionStorage', purpose, setBy }
}

// Cache API entry (service-worker offline cache).
function cache(key, purpose, setBy) {
  return { key, storage: 'Cache API', purpose, setBy }
}

export const STORAGE_INVENTORY = [
  ls('nandha-consent', 'Cookie-consent choice: accepted/declined, with the date it was made and the policy version.', 'src/lib/consent.js (ConsentBanner, Settings)'),
  ls('sb-<project-ref>-auth-token', 'Sign-in session (access + refresh tokens) — keeps you signed in between visits. Only set when you create an account and sign in.', 'Supabase Auth via src/lib/supabase.js', { pattern: true, codeRef: 'Supabase Auth (supabase-js default storageKey). The <project-ref> is the first part of the Supabase project URL.' }),
  ls('sb-<project-ref>-auth-token-code-verifier', 'One-time sign-in verification code (OAuth/PKCE). Temporary — removed when sign-in completes.', 'Supabase Auth via src/lib/supabase.js', { pattern: true, codeRef: 'Supabase Auth (supabase-js PKCE flow). Temporary: written during an OAuth sign-in and removed when the flow completes.' }),
  ls('nandha-liked', 'Songs you liked (list of track ids). Synced to Supabase when signed in; device-only for guests.', 'src/components/TrackRow.jsx, src/lib/userLibrary.js'),
  ls('nandha-followed-artists', 'Artists you follow. Synced to Supabase when signed in; device-only for guests.', 'src/pages/Library.jsx, src/lib/userLibrary.js'),
  ls('nandha-user-playlists', 'Playlists you created, with their track lists. Synced to Supabase when signed in; device-only for guests.', 'src/pages/Library.jsx, src/lib/userLibrary.js'),
  ls('nandha-playlist-remote-ids', 'Map from your on-device playlist ids to their synced Supabase ids, so edits update the same playlist on every device.', 'src/lib/userLibrary.js'),
  ls('nandha-recent-searches', 'Your last 8 searches, most recent first, shown as suggestions on the Search page.', 'src/lib/recentSearches.js'),
  ls('nandha-library-owner', 'Which account the on-device library (likes, follows, playlists, recents) belongs to, so signing out or switching accounts clears it instead of passing it to the next person.', 'src/lib/libraryOwner.js'),
  ls('nandha-lang-v2', 'Your language choice (English / Tamil / Hindi).', 'src/lib/i18n.js'),
  ls('nandha-player-radio', 'Autoplay (radio) on/off — whether similar songs keep playing after a track ends.', 'src/player/PlayerContext.jsx'),
  ls('nandha-player-volume', 'Your volume level.', 'src/player/PlayerContext.jsx'),
  ls('nandha-player-queue', 'The current play queue, so it survives a reload.', 'src/player/PlayerContext.jsx'),
  ls('nandha-player-userqueue', 'Tracks you queued yourself (Up Next), kept separate from the auto queue.', 'src/player/PlayerContext.jsx'),
  ls('nandha-player-smart-shuffle', 'Smart shuffle on/off.', 'src/player/PlayerContext.jsx'),
  ls('nandha-pinned-meta', 'Which tracks you pinned for offline listening (metadata only — the audio itself lives in the Cache API entry below).', 'src/lib/pwa.js'),
  ls('nandha-pinned-expired', 'Offline pins that expired after 7 days, so Library can show “Expired — download again” instead of the song silently disappearing.', 'src/lib/pwa.js'),
  ls('nandha-now-playing-id', 'The track that was playing, so the mini-player can show it again after a reload.', 'src/lib/pwa.js'),
  ls('nandha-follow-tombstones', 'Signed-in only: artists you unfollowed whose removal has not reached our servers yet, so a sync does not re-follow them.', 'src/lib/userLibrary.js'),
  ls('nandha-like-tombstones', 'Signed-in only: songs you unliked whose removal has not reached our servers yet, so a sync does not re-like them.', 'src/lib/userLibrary.js'),
  ls('nandha-play-queue-v1', 'Anonymous play counts (song id + count) recorded while offline, sent as anonymous totals when you are back online.', 'src/lib/playSync.js'),
  ls('nandha-sleep-default', 'Your default sleep-timer choice from Settings.', 'src/lib/sleepTimer.js'),
  ls('nandha-hidden-tracks', 'Tracks you hid from your library.', 'src/lib/hiddenTracks.js'),
  ls('nandha-streak', 'Your daily listening streak (days listened, last day).', 'src/lib/streak.js'),
  ls('nandha-aarti-alarm', 'Your morning Aarti alarm time and song.', 'src/lib/streak.js'),
  ls('nandha-aarti-fired', 'Marks that today’s Aarti alarm already rang, so it does not ring twice.', 'src/lib/streak.js'),
  ls('nandha-cache-v2:<list>', 'Short-lived (5-minute) cache of the track lists, so pages load instantly on revisit.', 'src/lib/cache.js, src/lib/redisGuard.js', { pattern: true, codeRef: 'src/lib/cache.js (LS_PREFIX = "nandha-cache-v2:") and src/lib/redisGuard.js (lsKey). <list> is the list name, e.g. home.' }),
  ls('nandha-redis-budget:<YYYY-MM>', 'This month’s count of home-list cache reads, so the app stays inside the free Redis quota.', 'src/lib/redisGuard.js', { pattern: true, codeRef: 'src/lib/redisGuard.js — `nandha-redis-budget:${year}-${month}`.' }),
  ls('nandha-song-of-day', 'Song of the Day override chosen by the admin (cached copy of the shared server value).', 'src/lib/adminStore.js'),
  ls('nandha-site-settings', 'Site settings set by the admin (cached copy of the shared server value).', 'src/lib/adminStore.js'),
  ls('nandha-admin-tracks', 'Admin-only: local copy of the track list used by the admin screens.', 'src/lib/adminStore.js'),
  ls('nandha-admin-albums', 'Admin-only: local copy of the album list used by the admin screens.', 'src/lib/adminStore.js'),
  ls('nandha-admin-artists', 'Admin-only: local copy of the artist list used by the admin screens.', 'src/lib/adminStore.js'),
  ls('nandha-admin-playlists', 'Admin-only: local copy of the playlist list used by the admin screens.', 'src/lib/adminStore.js'),
  ls('nandha-admin-lyrics', 'Admin-only: local copy of lyrics used by the admin screens.', 'src/lib/adminStore.js'),
  ls('nandha-admin-users', 'Admin-only: local copy of the user list used by the admin screens.', 'src/lib/adminStore.js'),
  ls('nandha-activity-log', 'Admin-only: log of admin actions on this device.', 'src/lib/adminStore.js'),
  ls('nandha-no-result-searches', 'Admin-only: searches that returned no results, so the admin can see what listeners could not find.', 'src/lib/adminStore.js'),
  ls('nandha-admin-track-draft-<id>', 'Admin-only: unsaved draft of the track being edited, so work is not lost on reload.', 'src/admin/TrackEditor.jsx, src/admin/hooks/useUnsavedGuard.jsx', { pattern: true, codeRef: 'src/lib/trackEditorSteps.js draftKey(trackId) — one draft per track id ("new" for creates).' }),
  ss('nandha-sw-update-reload-at', 'Session only: the time of the last automatic reload after an app update, so the app never reloads twice in a row.', 'src/lib/pwa.js'),
  ss('nandha-update-resume', 'Session only: the song and position that was playing when an app update reloaded the page, so playback can resume. Read once, then deleted.', 'src/lib/pwa.js'),
  cache('nandha-shell-v7', 'Offline copy of the app shell (HTML/CSS/JS) so the app opens without a network.', 'Service worker (public/sw.js)'),
  cache('nandha-api-v7', 'Offline copy of recent catalogue responses (track lists).', 'Service worker (public/sw.js)'),
  cache('nandha-audio-v2', 'Audio of tracks you pinned for offline listening (max 10, 7 days).', 'Service worker (public/sw.js), src/lib/pwa.js'),
  cache('nandha-covers-v7', 'Offline copy of album/track cover images.', 'Service worker (public/sw.js)'),
  cache('nandha-fonts-v7', 'Offline copy of the app fonts.', 'Service worker (public/sw.js)'),
]

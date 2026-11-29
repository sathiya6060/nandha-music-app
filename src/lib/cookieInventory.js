// Audited storage inventory (item 15, 29 Nov 2026).
//
// Every key the app actually sets, audited from the code — NOT a
// generic cookie list. The /cookies page renders from this module,
// and src/lib/__tests__/cookieInventory.test.js asserts that every
// literal key below appears in the app's own source (outside this
// file and the tests), so the page cannot drift from reality when a
// key is renamed or removed.
//
// Storage kinds:
// - localStorage: the app's only persistent store. It sets NO HTTP
//   cookies of its own (grep document.cookie → nothing) and uses NO
//   sessionStorage.
// - pattern: a key whose exact name is built at runtime by a library
//   (Supabase Auth) — the shape is fixed, the project ref varies.
//   `codeRef` names where the shape comes from.
// - Cache API: the service worker's offline caches (public/sw.js) —
//   not cookies, not localStorage, but listed here because users ask
//   "what is stored on my device?" and these are the honest answer.
export const STORAGE_INVENTORY = [
  {
    key: 'nandha-consent',
    storage: 'localStorage',
    purpose: 'Cookie-consent choice: accepted/declined, with the date it was made and the policy version.',
    setBy: 'src/lib/consent.js (ConsentBanner, Settings)',
  },
  {
    key: 'sb-<project-ref>-auth-token',
    storage: 'localStorage',
    pattern: true,
    codeRef: 'Supabase Auth (supabase-js default storageKey). The <project-ref> is the first part of the Supabase project URL.',
    purpose: 'Sign-in session (access + refresh tokens) — keeps you signed in between visits. Only set when you create an account and sign in.',
    setBy: 'Supabase Auth via src/lib/supabase.js',
  },
  {
    key: 'sb-<project-ref>-auth-token-code-verifier',
    storage: 'localStorage',
    pattern: true,
    codeRef: 'Supabase Auth (supabase-js PKCE flow). Temporary: written during an OAuth sign-in and removed when the flow completes.',
    purpose: 'One-time sign-in verification code (OAuth/PKCE). Temporary — removed when sign-in completes.',
    setBy: 'Supabase Auth via src/lib/supabase.js',
  },
  {
    key: 'nandha-liked',
    storage: 'localStorage',
    purpose: 'Songs you liked (list of track ids). Synced to Supabase when signed in; device-only for guests.',
    setBy: 'src/components/TrackRow.jsx, src/lib/userLibrary.js',
  },
  {
    key: 'nandha-followed-artists',
    storage: 'localStorage',
    purpose: 'Artists you follow. Synced to Supabase when signed in; device-only for guests.',
    setBy: 'src/pages/Library.jsx, src/lib/userLibrary.js',
  },
  {
    key: 'nandha-user-playlists',
    storage: 'localStorage',
    purpose: 'Playlists you created, with their track lists. Synced to Supabase when signed in; device-only for guests.',
    setBy: 'src/pages/Library.jsx, src/lib/userLibrary.js',
  },
  {
    key: 'nandha-playlist-remote-ids',
    storage: 'localStorage',
    purpose: 'Map from your on-device playlist ids to their synced Supabase ids, so edits update the same playlist on every device.',
    setBy: 'src/lib/userLibrary.js',
  },
  {
    key: 'nandha-recent-searches',
    storage: 'localStorage',
    purpose: 'Your last 8 searches, most recent first, shown as suggestions on the Search page.',
    setBy: 'src/lib/recentSearches.js',
  },
  {
    key: 'nandha-lang-v2',
    storage: 'localStorage',
    purpose: 'Your language choice (English / Tamil / Hindi).',
    setBy: 'src/lib/i18n.js',
  },
  {
    key: 'nandha-player-quality',
    storage: 'localStorage',
    purpose: 'Audio quality preference (128 / 320 kbps).',
    setBy: 'src/player/PlayerContext.jsx',
  },
  {
    key: 'nandha-player-radio',
    storage: 'localStorage',
    purpose: 'Autoplay (radio) on/off — whether similar songs keep playing after a track ends.',
    setBy: 'src/player/PlayerContext.jsx',
  },
  {
    key: 'nandha-player-volume',
    storage: 'localStorage',
    purpose: 'Your volume level.',
    setBy: 'src/player/PlayerContext.jsx',
  },
  {
    key: 'nandha-player-queue',
    storage: 'localStorage',
    purpose: 'The current play queue, so it survives a reload.',
    setBy: 'src/player/PlayerContext.jsx',
  },
  {
    key: 'nandha-player-userqueue',
    storage: 'localStorage',
    purpose: 'Tracks you queued yourself (Up Next), kept separate from the auto queue.',
    setBy: 'src/player/PlayerContext.jsx',
  },
  {
    key: 'nandha-player-smart-shuffle',
    storage: 'localStorage',
    purpose: 'Smart shuffle on/off.',
    setBy: 'src/player/PlayerContext.jsx',
  },
  {
    key: 'nandha-pinned-meta',
    storage: 'localStorage',
    purpose: 'Which tracks you pinned for offline listening (metadata only — the audio itself lives in the Cache API entry below).',
    setBy: 'src/lib/pwa.js',
  },
  {
    key: 'nandha-now-playing-id',
    storage: 'localStorage',
    purpose: 'The track that was playing, so the mini-player can show it again after a reload.',
    setBy: 'src/lib/pwa.js',
  },
  {
    key: 'nandha-hidden-tracks',
    storage: 'localStorage',
    purpose: 'Tracks you hid from your library.',
    setBy: 'src/lib/hiddenTracks.js',
  },
  {
    key: 'nandha-streak',
    storage: 'localStorage',
    purpose: 'Your daily listening streak (days listened, last day).',
    setBy: 'src/lib/streak.js',
  },
  {
    key: 'nandha-aarti-alarm',
    storage: 'localStorage',
    purpose: 'Your morning Aarti alarm time and song.',
    setBy: 'src/lib/streak.js',
  },
  {
    key: 'nandha-aarti-fired',
    storage: 'localStorage',
    purpose: 'Marks that today’s Aarti alarm already rang, so it does not ring twice.',
    setBy: 'src/lib/streak.js',
  },
  {
    key: 'nandha-cache-v1:<list>',
    storage: 'localStorage',
    pattern: true,
    codeRef: 'src/lib/cache.js (LS_PREFIX = "nandha-cache-v1:") and src/lib/redisGuard.js (lsKey). <list> is the list name, e.g. home.',
    purpose: 'Short-lived (5-minute) cache of the track lists, so pages load instantly on revisit.',
    setBy: 'src/lib/cache.js, src/lib/redisGuard.js',
  },
  {
    key: 'nandha-redis-budget:<YYYY-MM>',
    storage: 'localStorage',
    pattern: true,
    codeRef: 'src/lib/redisGuard.js — `nandha-redis-budget:${year}-${month}`.',
    purpose: 'This month’s count of home-list cache reads, so the app stays inside the free Redis quota.',
    setBy: 'src/lib/redisGuard.js',
  },
  {
    key: 'nandha-song-of-day',
    storage: 'localStorage',
    purpose: 'Admin-only: the song the admin picked as Song of the Day.',
    setBy: 'src/lib/adminStore.js',
  },
  {
    key: 'nandha-site-settings',
    storage: 'localStorage',
    purpose: 'Admin-only: site settings (announcement text, feature flags).',
    setBy: 'src/lib/adminStore.js',
  },
  {
    key: 'nandha-admin-tracks',
    storage: 'localStorage',
    purpose: 'Admin-only: local copy of the track list used by the admin screens.',
    setBy: 'src/lib/adminStore.js',
  },
  {
    key: 'nandha-admin-albums',
    storage: 'localStorage',
    purpose: 'Admin-only: local copy of the album list used by the admin screens.',
    setBy: 'src/lib/adminStore.js',
  },
  {
    key: 'nandha-admin-artists',
    storage: 'localStorage',
    purpose: 'Admin-only: local copy of the artist list used by the admin screens.',
    setBy: 'src/lib/adminStore.js',
  },
  {
    key: 'nandha-admin-playlists',
    storage: 'localStorage',
    purpose: 'Admin-only: local copy of the playlist list used by the admin screens.',
    setBy: 'src/lib/adminStore.js',
  },
  {
    key: 'nandha-admin-lyrics',
    storage: 'localStorage',
    purpose: 'Admin-only: local copy of lyrics used by the admin screens.',
    setBy: 'src/lib/adminStore.js',
  },
  {
    key: 'nandha-admin-users',
    storage: 'localStorage',
    purpose: 'Admin-only: local copy of the user list used by the admin screens.',
    setBy: 'src/lib/adminStore.js',
  },
  {
    key: 'nandha-activity-log',
    storage: 'localStorage',
    purpose: 'Admin-only: log of admin actions on this device.',
    setBy: 'src/lib/adminStore.js',
  },
  {
    key: 'nandha-no-result-searches',
    storage: 'localStorage',
    purpose: 'Admin-only: searches that returned no results, so the admin can see what listeners could not find.',
    setBy: 'src/lib/adminStore.js',
  },
  {
    key: 'nandha-admin-track-draft-<id>',
    storage: 'localStorage',
    pattern: true,
    codeRef: 'src/lib/trackEditorSteps.js draftKey(trackId) — one draft per track id ("new" for creates).',
    purpose: 'Admin-only: unsaved draft of the track being edited, so work is not lost on reload.',
    setBy: 'src/admin/TrackEditor.jsx, src/admin/hooks/useUnsavedGuard.jsx',
  },
  {
    key: 'nandha-shell-v2',
    storage: 'Cache API',
    purpose: 'Offline copy of the app shell (HTML/CSS/JS) so the app opens without a network.',
    setBy: 'Service worker (public/sw.js)',
  },
  {
    key: 'nandha-api-v2',
    storage: 'Cache API',
    purpose: 'Offline copy of recent catalogue responses (track lists).',
    setBy: 'Service worker (public/sw.js)',
  },
  {
    key: 'nandha-audio-v2',
    storage: 'Cache API',
    purpose: 'Audio of tracks you pinned for offline listening (max 50).',
    setBy: 'Service worker (public/sw.js), src/lib/pwa.js',
  },
  {
    key: 'nandha-covers-v2',
    storage: 'Cache API',
    purpose: 'Offline copy of album/track cover images.',
    setBy: 'Service worker (public/sw.js)',
  },
  {
    key: 'nandha-fonts-v2',
    storage: 'Cache API',
    purpose: 'Offline copy of the app fonts.',
    setBy: 'Service worker (public/sw.js)',
  },
]

// Player constants — split from PlayerContext.jsx (item #11, 29 Nov 2026).
// Verbatim move, behaviour identical. The guest-gate comment in
// src/lib/guestGate.js notes the 5s limit "lives in PlayerContext" for
// a grep-based smoke check — PlayerContext.jsx re-exports these names,
// so that check still holds.

/** Guest preview limit (user rule, 26 Nov 2026): without sign-in only the
 *  first 5 seconds of a song play; signed-in users get the full song.
 *  Enforced in the <audio> timeupdate handler + seekTo. */
export const PREVIEW_SECONDS = 5

/**
 * Double-tap grace (28 Nov 2026, PR #17): a second Play tap that
 * lands within this window after a Play request is an accidental
 * double-tap, not a deliberate Pause / restart. Live: two taps
 * ~466 ms apart stopped the song at 0:00 — the warm signed-URL
 * mint resolves in ~0 ms (cached URL), so PR #16's isLoading
 * no-op, which only covers the mint window, had already cleared
 * and the second tap toggled Pause / reloaded the track. 700 ms
 * covers double-taps while a deliberate Pause 700 ms+ after Play
 * still works at once.
 */
export const DOUBLE_TAP_GRACE_MS = 700

// localStorage keys (per-device player state + prefs).
export const LS_VOLUME = 'nandha-player-volume'
// Task 3 (30 Nov 2026): LS_QUALITY ('nandha-player-quality') is
// GONE — the 320 kbps option was removed, so no quality preference
// is stored any more. (A stale key left in a user's browser is
// harmless: nothing reads it. localData's export list no longer
// includes it either.)
export const LS_QUEUE = 'nandha-player-queue'
export const LS_NOW_PLAYING = 'nandha-now-playing-id'
// Spotify batch (27 Nov 2026): user-added queue (PT-015), Smart
// Shuffle (PT-017) and radio autoplay (PT-016) are per-device prefs.
export const LS_USER_QUEUE = 'nandha-player-userqueue'
export const LS_SMART_SHUFFLE = 'nandha-player-smart-shuffle'
export const LS_RADIO = 'nandha-player-radio'

// Guest preview limit (user rule, 26 Nov 2026): without sign-in only the
// first 5 seconds of a song play; signed-in users get the full song.
// Enforced in the <audio> timeupdate handler + seekTo (see below).
// (PREVIEW_SECONDS is exported at the top of this file for tests.)
export const UNPLAYABLE_NOTICE = 'Could not play this track — try again'

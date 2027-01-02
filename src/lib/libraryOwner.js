// Library ownership (sign-out leak fix, 2 Jan 2027): the shared
// localStorage library keys carry no owner, so on a shared device
// the next account used to inherit — and at its sign-in merge,
// upload — the previous account's likes, follows, playlists and
// recents whenever the player-side clear did not run (direct
// account switch, session expiry, blocked restore). The owner
// marker records whose library the shared keys currently hold: a
// user uuid, or 'guest'. Guest data still merges into the first
// account that signs in (the long-standing behaviour); a previous
// account's data never does. Kept apart from userLibrary.js, which
// sits at its line-budget ratchet.
//
// Key names are duplicated here on purpose, as in userLibrary.js:
// TrackRow.jsx owns 'nandha-liked', Library.jsx the followed and
// playlist keys, recentSearches.js the recents key. If a key ever
// changes, change it here too.
const LIBRARY_OWNER_KEY = 'nandha-library-owner'
export const GUEST_OWNER = 'guest'
const SHARED_LIBRARY_KEYS = [
  'nandha-liked',
  'nandha-followed-artists',
  'nandha-user-playlists',
  'nandha-playlist-remote-ids',
  'nandha-recent-searches',
]
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function readLibraryOwner() {
  try {
    return localStorage.getItem(LIBRARY_OWNER_KEY)
  } catch {
    return null
  }
}

/**
 * Drop the shared library keys and hand the device back to the
 * guest. The per-user tombstones stay: they are keyed by account id
 * and the same account still needs them at its next sign-in.
 */
export function clearLocalLibrary() {
  for (const key of SHARED_LIBRARY_KEYS) {
    try { localStorage.removeItem(key) } catch { /* ignore */ }
  }
  try { localStorage.setItem(LIBRARY_OWNER_KEY, GUEST_OWNER) } catch { /* ignore */ }
  try {
    window.dispatchEvent(new CustomEvent('nandha-liked-changed'))
    window.dispatchEvent(new CustomEvent('nandha-followed-changed'))
    window.dispatchEvent(new CustomEvent('nandha-playlists-changed'))
    window.dispatchEvent(new CustomEvent('nandha-recent-searches-changed'))
  } catch { /* no window (tests) — storage is already clear */ }
}

/**
 * Sign-in guard, run synchronously before any merge (ahead of the
 * recent-searches merge AppShell starts right after the library
 * merge, so recents clear in time too): if the shared keys still
 * hold a different account's library, clear them, then record the
 * new owner. No marker means guest data from before the marker
 * existed; it merges as guest data always has.
 */
export function prepareLibraryForUser(userId, currentUserId) {
  if (typeof userId !== 'string' || !UUID_RE.test(userId)) return
  const owner = readLibraryOwner()
  const previousAccount =
    (currentUserId && currentUserId !== userId) ||
    (owner && owner !== GUEST_OWNER && owner !== userId)
  if (previousAccount) clearLocalLibrary()
  try { localStorage.setItem(LIBRARY_OWNER_KEY, userId) } catch { /* ignore */ }
}

/**
 * True when signing out must clear the shared keys: a live sync
 * user, or an owner marker naming an account whose session expired
 * or was refused while away. Guest data (guest or absent marker,
 * no live user) is a no-session restore, not a sign-out — it stays.
 */
export function libraryBelongsToAccount(currentUserId) {
  const owner = readLibraryOwner()
  return Boolean(currentUserId) || Boolean(owner && owner !== GUEST_OWNER)
}

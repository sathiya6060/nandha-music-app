// Library localStorage helpers (item 10, 29 Nov 2026): moved verbatim
// out of pages/Library.jsx, which must only export the Library page
// component (react/only-export-components). Artist, Home, MixPage,
// PlaylistDetail, Playlists and Library itself import from here.

export const USER_PLAYLISTS_KEY = 'nandha-user-playlists'
export const FOLLOWED_KEY = 'nandha-followed-artists'

export function getUserPlaylists() {
  try {
    const raw = localStorage.getItem(USER_PLAYLISTS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function getFollowedArtistIds() {
  try {
    const raw = localStorage.getItem(FOLLOWED_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(parsed) ? parsed : [])
  } catch {
    return new Set()
  }
}

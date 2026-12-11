// Catalog React Query hooks (query keys match src/lib/cache.js).
// Split from supabaseCatalog.js (item #11, 29 Nov 2026):
// verbatim move, behaviour identical.

import { useQuery } from '@tanstack/react-query'
import { cachedFetch } from '../redisGuard.js'
import { queryClientOptions } from '../cache.js'
import { fetchTracks, fetchTrack, fetchArtists, fetchAlbums, fetchPlaylists } from './catalogFetch.js'
import { stripPrivateTrackFields, filterReleased } from './catalogMappers.js'

const QUERY_DEFAULTS = queryClientOptions?.defaultOptions?.queries ?? {}
const STALE_TIME = 5 * 60 * 1000

// ---------------------------------------------------------------------------
// React Query hooks (query keys match src/lib/cache.js invalidation)
// ---------------------------------------------------------------------------
export function useTracks({ publishedOnly = true, guardKey = null } = {}) {
  return useQuery({
    // A guarded query gets its own key: without the `cache` field it
    // collides with the plain ['tracks', {publishedOnly}] query that
    // PlayerContext / AartiAlarmWatcher mount globally, and React Query
    // runs only one queryFn for the shared key — the unguarded one —
    // so the guarded cachedFetch (and Redis) never executed at all.
    queryKey: ['tracks', { publishedOnly, ...(guardKey ? { cache: guardKey } : {}) }],
    queryFn: async () => {
      if (guardKey) {
        // Review #8: the guarded key is SHARED (Redis / localStorage),
        // so the cached value must never carry the signed-in review
        // columns. Strip before cachedFetch stores it, and strip the
        // read too (an entry written before this fix).
        const sharedLoader = async () =>
          stripPrivateTrackFields(await fetchTracks({ publishedOnly }))
        const shared = stripPrivateTrackFields(
          await cachedFetch(guardKey, sharedLoader, { ttlSeconds: 600, priority: 'high' }),
        )
        // P2-21: the shared entry can be built outside fetchTracks
        // (the redis-cache Edge Function maps its own rows) or before
        // this fix, so re-apply the release gate to whatever it holds.
        return publishedOnly ? filterReleased(shared) : shared
      }
      return fetchTracks({ publishedOnly })
    },
    ...QUERY_DEFAULTS,
    staleTime: STALE_TIME,
  })
}

export function useTrack(idOrSlug) {
  return useQuery({
    queryKey: ['track', idOrSlug],
    queryFn: () => fetchTrack(idOrSlug),
    ...QUERY_DEFAULTS,
    staleTime: STALE_TIME,
    enabled: Boolean(idOrSlug),
  })
}

export function useAlbums() {
  return useQuery({
    queryKey: ['albums'],
    queryFn: () => fetchAlbums(),
    ...QUERY_DEFAULTS,
    staleTime: STALE_TIME,
  })
}

export function useArtists() {
  return useQuery({
    queryKey: ['artists'],
    queryFn: () => fetchArtists(),
    ...QUERY_DEFAULTS,
    staleTime: STALE_TIME,
  })
}

export function usePlaylists({ admin = false } = {}) {
  return useQuery({
    queryKey: ['playlists', { admin }],
    queryFn: () => fetchPlaylists({ admin }),
    ...QUERY_DEFAULTS,
    staleTime: STALE_TIME,
  })
}

/**
 * Nandha Music — 5-layer free caching.
 *
 * Layers (cheapest / fastest first):
 *   1. In-memory Map cache with TTL (this module)
 *   2. localStorage cache for lists (versioned, survives reload)
 *   3. Upstash Redis via REST (shared across devices; no-op when unconfigured)
 *   4. React Query defaults (`queryClientOptions`) — staleTime per query type
 *   5. Supabase origin (the source of truth; reached only on a miss)
 *
 * Every layer fails gracefully: a missing/unconfigured layer is skipped,
 * never throws, and the caller still gets data from the next layer down.
 * Nothing here stores credentials — the Upstash token comes from env
 * (see src/lib/config.js) and is only ever sent to the configured REST URL.
 *
 * Redis writes (SET/DEL) go through the guard's write proxy
 * (src/lib/redisGuard.js -> redis-cache Edge Function), never direct
 * from the browser. Reads go through the guard's tiered cachedFetch.
 */
import { redisDelViaProxy, invalidateCachedFetch } from './redisGuard.js';
import { supabase } from './supabase.js';
import { reportError } from './monitoring.js';
import {
  enqueuePlays,
  readPlayQueue,
  clearPlayQueue,
  dropPlayQueueEntries,
  markPlayFlushFailed,
  MAX_FLUSH_ATTEMPTS,
  registerPlaySync,
} from './playSync.js';

// ---------------------------------------------------------------------------
// TTLs
// ---------------------------------------------------------------------------
export const TTL = {
  homeFeedMs: 10 * 60 * 1000, // 10 min
  searchMs: 5 * 60 * 1000, // 5 min
  trackDetailMs: 60 * 60 * 1000, // 1 hr
  listsMs: 5 * 60 * 1000, // 5 min (localStorage lists)
};

export const CACHE_VERSION = 'nandha-cache-v1';
const LS_PREFIX = `${CACHE_VERSION}:`;

// ---------------------------------------------------------------------------
// Layer 1 — in-memory Map cache with TTL
// ---------------------------------------------------------------------------
const memoryCache = new Map(); // key -> { value, expiresAt }

function memoryDelete(key) {
  memoryCache.delete(key);
}

function memoryClear(prefix = '') {
  if (!prefix) {
    memoryCache.clear();
    return;
  }
  for (const key of [...memoryCache.keys()]) {
    if (key.startsWith(prefix)) memoryCache.delete(key);
  }
}

// ---------------------------------------------------------------------------
// Layer 2 — localStorage cache for lists (versioned)
// ---------------------------------------------------------------------------
function lsAvailable() {
  try {
    return typeof localStorage !== 'undefined' && localStorage !== null;
  } catch {
    return false;
  }
}

function lsKey(key) {
  return `${LS_PREFIX}${key}`;
}

function lsDelete(key) {
  if (!lsAvailable()) return;
  try {
    localStorage.removeItem(lsKey(key));
  } catch {
    /* ignore */
  }
}

function lsClear(prefix = '') {
  if (!lsAvailable()) return;
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(LS_PREFIX + prefix)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// Layer 3 — Upstash Redis (guarded; see src/lib/redisGuard.js)
// ---------------------------------------------------------------------------
// Reads go through the guard's tiered cachedFetch (memory -> localStorage
// -> Redis GET -> loader). Writes below go through the guard's write proxy
// (redis-cache Edge Function). The browser NEVER calls the Upstash REST
// API directly for writes, and never holds the full-access token.

/** DEL one or more keys from Redis via the write proxy. Best-effort, never throws. */
async function redisDel(...keys) {
  if (keys.length === 0) return;
  await redisDelViaProxy(...keys);
}

// ---------------------------------------------------------------------------
// Layer 4 — React Query defaults + cache keys
// ---------------------------------------------------------------------------
export const queryClientOptions = {
  defaultOptions: {
    queries: {
      // Lists (home feed, albums, playlists): fresh for 5 min.
      staleTime: 5 * 60 * 1000,
      gcTime: 30 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
};

const cacheKeys = {
  track: (id) => ['track', id],
  tracks: (filters = {}) => ['tracks', filters],
  home: () => ['home'],
  search: (query) => ['search', (query ?? '').trim().toLowerCase()],
  album: (id) => ['album', id],
  playlist: (id) => ['playlist', id],
  library: (userId = 'me') => ['library', userId],
};

// ---------------------------------------------------------------------------
// Invalidation — clears memory + localStorage + Redis (best-effort),
// and forwards to React Query when a client has been bound (layer 4).
// ---------------------------------------------------------------------------
let boundQueryClient = null;

/**
 * React Query invalidation hook: the app calls this once with its
 * QueryClient (created in main.jsx) so cache invalidations also bust
 * React Query. Safe to never call — the other layers still clear.
 */
export function bindQueryClient(queryClient) {
  boundQueryClient = queryClient ?? null;
  return boundQueryClient;
}

function invalidateQueryClient(predicate) {
  if (!boundQueryClient) return;
  try {
    boundQueryClient.invalidateQueries({ predicate });
  } catch {
    /* ignore — React Query is optional */
  }
}

function memoryKeyFor(cacheKeyArray) {
  return cacheKeyArray.join(':');
}

export async function invalidateTrack(id) {
  memoryDelete(memoryKeyFor(cacheKeys.track(id)));
  memoryDelete(memoryKeyFor(cacheKeys.tracks()));
  lsDelete(`track:${id}`);
  lsDelete('tracks');
  // M35: no Redis DEL here — only 'home' is ever written to Redis
  // (Home's cachedFetch, guard key 'home'), so 'track:<id>' /
  // 'tracks' keys can never exist; each DEL was a wasted Edge
  // Function call + a counted command.
  invalidateQueryClient(
    (q) => q.queryKey[0] === 'track' || q.queryKey[0] === 'tracks',
  );
}

export async function invalidateHome() {
  memoryDelete(memoryKeyFor(cacheKeys.home()));
  lsDelete('home');
  await redisDel('home');
  invalidateQueryClient((q) => q.queryKey[0] === 'home');
}

export async function invalidateSearch() {
  memoryClear('search:');
  lsClear('search:');
  // M35: search is never wired through Redis (per-query keys would
  // burn the budget), so there is no 'search' Redis key to delete.
  invalidateQueryClient((q) => q.queryKey[0] === 'search');
}

/**
 * Invalidate the whole Supabase catalog (Phase 1 / B1): called after
 * every successful admin write so public pages refresh. Clears the
 * memory + localStorage tiers, the Redis keys, and every React Query
 * key the catalog hooks use (track/tracks/album/albums/artist/artists/
 * playlist/playlists/home/search/library).
 */
export async function invalidateCatalog(trackId) {
  memoryClear('');
  lsClear('');
  // Also drop the redisGuard tier-1 (memory) cachedFetch entries —
  // otherwise a React Query refetch after an admin write would serve
  // the stale 'home' / 'track:<id>' value for up to its TTL.
  invalidateCachedFetch();
  if (trackId) {
    memoryDelete(memoryKeyFor(cacheKeys.track(trackId)));
    lsDelete(`track:${trackId}`);
  }
  // Invalidate React Query FIRST: invalidateQueries triggers the
  // refetch of every mounted list immediately. The Redis DEL below
  // is a network round-trip — awaiting it first delayed the list
  // refresh by seconds after a delete/save, so the admin list kept
  // showing the deleted row until a manual reload (28 Nov 2026).
  invalidateQueryClient((q) =>
    ['track', 'tracks', 'album', 'albums', 'artist', 'artists', 'playlist', 'playlists', 'home', 'search', 'library'].includes(
      q.queryKey[0],
    ),
  );
  // M35: 'home' is the only Redis key the app ever writes (Home's
  // cachedFetch, guard key 'home'). 'tracks' / 'search' keys can
  // never exist — the DELs for them were wasted Edge Function calls.
  await redisDel('home');
}

// ---------------------------------------------------------------------------
// Play-count buffering — never write on every play.
// ---------------------------------------------------------------------------
const FLUSH_INTERVAL_MS = 5 * 60 * 1000; // 5 min
// record_plays accepts at most this many rows per call (review #10).
const PLAY_RPC_BATCH = 50;
let flushTimer = null;
let visibilityListenerAttached = false;

function ensureFlushTimer() {
  if (flushTimer !== null) return;
  flushTimer = setInterval(() => {
    void flushPlays();
  }, FLUSH_INTERVAL_MS);
  // Don't keep a Node/vite process alive just for the flush timer.
  if (typeof flushTimer.unref === 'function') flushTimer.unref();
}

function ensureVisibilityFlush() {
  if (visibilityListenerAttached || typeof document === 'undefined') return;
  visibilityListenerAttached = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushPlays();
  });
  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', () => void flushPlays());
  }
}

// Item 19 — arm the reconnect flush once a play is counted:
// Background Sync when the browser has it, else an 'online'
// listener. Review #15: re-armed on EVERY counted play — the sync tag
// is consumed when it fires, so arming once per page left a second
// offline period with no reconnect flush. registerPlaySync attaches
// the online listener at most once.
function ensurePlaySync() {
  void registerPlaySync(() => flushPlays());
}

/**
 * Record a play locally. Queued in the durable play queue
 * (localStorage; in-memory fallback when localStorage is
 * unavailable) and flushed to Supabase `play_events` every 5 min or
 * when the tab is hidden/closed — and promptly by the player when a
 * play is counted (30s threshold or track end, see PlayerContext),
 * so admin stats move at once. Never on every play. A play recorded
 * while offline survives a tab close and flushes on reconnect.
 * No-op when Supabase is unconfigured — counts stay local only.
 */
export function recordPlay(trackId) {
  if (!trackId) return;
  enqueuePlays([{ trackId, count: 1 }]);
  ensureFlushTimer();
  ensureVisibilityFlush();
  ensurePlaySync();
}

/**
 * True when a flush failure is an auth rejection (no INSERT grant):
 * PostgREST surfaces it as HTTP 401/403 or Postgres code 42501.
 * Such rows can never succeed for this caller — they must be
 * dropped, not re-queued forever.
 */
function isAuthError(err) {
  if (!err || typeof err !== 'object') return false;
  if (err.status === 401 || err.status === 403) return true;
  return err.code === '42501';
}

/** Flush buffered play counts to Supabase `play_events`. Best-effort.
 * play_events.track_id is a DB uuid FK, but the player records the
 * UI track id (the slug) — resolve slugs to uuids first. Rows that
 * cannot be resolved (e.g. a local-only track) are dropped, not
 * re-queued forever: re-queueing them would retry a FK violation
 * on every flush.
 *
 * Item 19 — the queue is durable: recordPlay writes localStorage
 * (playSync.js), so a play recorded while offline survives a tab
 * close and this flush picks it up on reconnect. The attempt reads
 * the queue once; on success the attempted entries are dropped
 * (cut off at their queuedAt, so a play recorded mid-flush for the
 * same track is NOT dropped with them); on a transient failure the
 * entries stay queued for the next attempt; on an auth
 * rejection (401/403/42501 — e.g. a guest's plays, which have no
 * INSERT grant) they are dropped, because retrying can never
 * succeed.
 *
 * Task 1 (30 Nov 2026) — bounded retry: a transient failure no
 * longer retries forever. Only entries past their `nextRetryAt`
 * are attempted (an entry in backoff makes the flush return
 * `{ flushed: 0, skipped: 'backoff' }`); each failed attempt
 * backs the entry off exponentially (1m → 15m cap, see
 * playSync.js); after MAX_FLUSH_ATTEMPTS (5) the entry is
 * DROPPED — loudly, via reportError naming the count and
 * the attempt count, and `dropped: 'max-attempts'` in the
 * result — never silently. */
export async function flushPlays() {
  const queued = readPlayQueue();
  if (queued.length === 0) return { flushed: 0 };
  if (!supabase) {
    // No backend: the counts can never flush — drop the queue.
    clearPlayQueue();
    return { flushed: 0, skipped: 'no-supabase' };
  }
  // Task 1: only entries past their backoff are attempted. A
  // not-yet-due entry is never in the attempted set, so a
  // successful flush can never drop it by accident.
  const now = Date.now();
  const due = queued.filter((e) => (e.nextRetryAt ?? 0) <= now);
  if (due.length === 0) return { flushed: 0, skipped: 'backoff' };
  const entries = due.map((e) => [e.trackId, e.count]);
  const cutoff = Math.max(0, ...due.map((e) => e.queuedAt || 0));
  // M12: only RESOLVABLE rows are ever re-queued. The old catch block
  // re-queued all `entries`, including rows already filtered out as
  // unresolvable — so a dropped row cycled through resolveTrackDbIds
  // on every flush forever.
  let resolvableEntries = [];
  // Review #10: the entries actually sent to record_plays this flush.
  let sentEntries = [];
  let flushUserId = null;
  try {
    // NOTE (S9, 27 Nov 2026): this dynamic import() is INTENTIONALLY
    // kept, even though Vite flags it INEFFECTIVE_DYNAMIC_IMPORT.
    // A static import would create a cycle (cache.js -> supabaseCatalog.js
    // -> cache.js) and supabaseCatalog.js reads queryClientOptions at
    // MODULE TOP LEVEL (QUERY_DEFAULTS, spread into every useQuery) —
    // if cache.js initialised first, that read would see `undefined`
    // and every query would silently lose its staleTime defaults.
    // The dynamic import runs at flush time, long after both modules
    // have initialised, so the live binding is correct. Do not
    // "fix" this one without moving QUERY_DEFAULTS out of module scope.
    const { resolveTrackDbIds } = await import('./supabaseCatalog.js');
    const dbIds = await resolveTrackDbIds(entries.map(([trackId]) => trackId));
    resolvableEntries = entries.filter(([trackId]) => dbIds.get(trackId));
    // Review #11: when the slug lookup itself FAILED (offline / REST
    // error), an unresolved id is not proof the track has no DB row —
    // keep those plays queued (bounded retry) instead of dropping them.
    const lookupFailed = dbIds?.lookupFailed === true;
    // 023 (7 Dec 2026): plays are counted SERVER-side. Clients have no
    // INSERT grant on play_events; record_plays() requires a session,
    // counts only published tracks, dedupes per user+track (120 s) and
    // caps per user per day. user_id comes from the JWT, never the client.
    // The session is read only so a rejection can be classified
    // (guest vs signed-in) when reporting errors.
    try {
      const { data } = await supabase.auth.getSession()
      flushUserId = data?.session?.user?.id ?? null
    } catch {
      flushUserId = null
    }
    const rows = resolvableEntries.map(([track_id, count]) => ({
      track_id: dbIds.get(track_id),
      count,
    }));
    const unresolved = entries.filter(([trackId]) => !dbIds.get(trackId));
    const dropped = lookupFailed ? [] : unresolved;
    const unresolvedIds = new Set(unresolved.map(([trackId]) => trackId));
    if (dropped.length > 0) {
      reportError(new Error(`dropping ${dropped.length} play counts with no DB track id`), { source: 'cache', table: 'play_events', op: 'write' });
      dropPlayQueueEntries(unresolvedIds, cutoff);
    } else if (lookupFailed && unresolved.length > 0) {
      // Review #11: transient — back off and retry later.
      const lookupRetry = markPlayFlushFailed(unresolvedIds, cutoff, Date.now());
      if (lookupRetry.dropped.length > 0) {
        reportError(new Error(`track id lookup failed ${MAX_FLUSH_ATTEMPTS} times, dropping ${lookupRetry.dropped.length} plays`), { source: 'cache', table: 'play_events', op: 'write' });
      }
    }
    if (rows.length === 0) {
      // Nothing resolvable: the unresolvable ids were dropped above
      // (they would never resolve later); a failed lookup keeps them.
      return lookupFailed
        ? { flushed: 0, skipped: 'lookup-failed' }
        : { flushed: 0, skipped: 'no-db-id' };
    }
    // Review #10: record_plays takes at most PLAY_RPC_BATCH rows per
    // call. Only the rows actually SENT may be dropped on success — the
    // old code dropped every attempted entry, losing plays 51-200.
    sentEntries = resolvableEntries.slice(0, PLAY_RPC_BATCH);
    const { error } = await supabase.rpc('record_plays', { p_plays: rows.slice(0, PLAY_RPC_BATCH) });
    if (error) throw error;
    // Success: drop the SENT entries (cut off at their queuedAt — a
    // play recorded mid-flush survives). Unsent rows stay queued for
    // the next flush.
    dropPlayQueueEntries(new Set(sentEntries.map(([trackId]) => trackId)), cutoff);
    const remaining = resolvableEntries.length - sentEntries.length;
    return remaining > 0
      ? { flushed: sentEntries.length, remaining }
      : { flushed: sentEntries.length };
  } catch (err) {
    if (isAuthError(err)) {
      // Auth rejection: these rows can never succeed for this
      // caller — drop them instead of retrying forever.
      dropPlayQueueEntries(
        new Set(sentEntries.map(([trackId]) => trackId)),
        cutoff,
      );
      // Guest auth rejection is expected (no INSERT grant) and must
      // not create Sentry noise. A signed-in auth rejection is a
      // real RLS/grant failure, so preserve and report it.
      if (flushUserId) {
        reportError(err, { source: 'cache', table: 'play_events', op: 'write' });
      }
      return { flushed: 0, error: err?.message ?? String(err), dropped: 'auth' };
    }
    // Transient failure: the attempted entries back off (their
    // nextRetryAt moves out and attempts rises by one), so the
    // next flush skips them until then; dropped (unresolvable)
    // rows stay dropped. After MAX_FLUSH_ATTEMPTS an entry is
    // dropped — loudly: reportError below records it, and the
    // result carries dropped: 'max-attempts'. A failed play must
    // never disappear silently.
    // (The old code re-queued resolvable rows into an in-memory
    // buffer — the durable queue now IS the retry store.)
    const { dropped } = markPlayFlushFailed(
      new Set(sentEntries.map(([trackId]) => trackId)),
      cutoff,
      Date.now(),
    );
    if (dropped.length > 0) {
      reportError(new Error(`play flush failed ${MAX_FLUSH_ATTEMPTS} times, dropping ${dropped.length} plays`), { source: 'cache', table: 'play_events', op: 'write' });
    }
    reportError(err, { source: 'cache', table: 'play_events', op: 'write' });
    return {
      flushed: 0,
      error: err?.message ?? String(err),
      ...(dropped.length > 0 ? { dropped: 'max-attempts' } : {}),
    };
  }
}

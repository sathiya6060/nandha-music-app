/**
 * Nandha Music — app configuration.
 *
 * Env-based only. NO credentials are hard-coded here (or anywhere in the
 * app). All secrets live in environment variables:
 *
 *   VITE_SUPABASE_URL               Supabase project URL
 *   VITE_SUPABASE_ANON_KEY          Supabase publishable (anon) key
 *   VITE_AUDIO_BASE_URL             Cloudflare R2 public base URL for audio
 *                                   e.g. https://audio.nandhamusic.example
 *   VITE_UPSTASH_REDIS_REST_URL     Upstash Redis REST URL (optional)
 *   VITE_UPSTASH_REDIS_REST_TOKEN   Upstash Redis REST token (optional)
 *                                   — READ-ONLY token only (see
 *                                   src/lib/redisGuard.js). The
 *                                   full-access token lives ONLY in the
 *                                   redis-cache Edge Function env.
 *   VITE_TURNSTILE_SITE_KEY       Cloudflare Turnstile site key (public).
 *                                   When empty, auth forms work exactly
 *                                   as before — no widget, no gating.
 *                                   The secret key NEVER goes here; it
 *                                   lives only in the Supabase dashboard
 *                                   (Auth > Bot and Abuse Protection).
 *                                   See docs/auth.md.
 *   VITE_REDIS_MONTHLY_BUDGET       Redis command budget/month, default
 *                                   450000 (90% of the 500K free tier).
 * Copy `.env.example` (when present) to `.env.local` and fill in values.
 */

const env = import.meta.env ?? {};

/**
 * Strip trailing slashes without a regex (S8786: the old
 * `.replace(/\/+$/, '')` shape is flagged for backtracking risk).
 * Pure string walk; used for base URLs below.
 */
export function stripTrailingSlashes(s) {
  const str = typeof s === 'string' ? s : ''
  let end = str.length
  while (end > 0 && str[end - 1] === '/') end -= 1
  return str.slice(0, end)
}

function readEnv(name) {
  const fromImportMeta = env[name];
  if (typeof fromImportMeta === 'string' && fromImportMeta.trim() !== '') {
    return fromImportMeta.trim();
  }
  // Node test harness only (~/workspace/mobile-verify/test-redis-guard.mjs,
  // outside the repo tree): the browser build never has process.env.
  if (typeof process !== 'undefined' && process?.env?.[name]) {
    const v = process.env[name];
    if (typeof v === 'string' && v.trim() !== '') return v.trim();
  }
  return '';
}

/** Monthly Redis command budget; invalid/missing -> 450,000 (90% of free). */
function parseBudget(raw) {
  const n = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : 450_000;
}

export const config = {
  supabaseUrl: readEnv('VITE_SUPABASE_URL'),
  supabaseAnonKey: readEnv('VITE_SUPABASE_ANON_KEY'),
  /** Cloudflare R2 public base URL for audio files (no trailing slash). */
  audioBaseUrl: stripTrailingSlashes(readEnv('VITE_AUDIO_BASE_URL')),
  upstashRedisUrl: stripTrailingSlashes(readEnv('VITE_UPSTASH_REDIS_REST_URL')),
  upstashRedisToken: readEnv('VITE_UPSTASH_REDIS_REST_TOKEN'),
  /** Cloudflare Turnstile site key (public). Empty = no CAPTCHA widget. */
  turnstileSiteKey: readEnv('VITE_TURNSTILE_SITE_KEY'),
  /** Monthly Redis command budget (redisGuard.js). Default 450,000. */
  redisMonthlyBudget: parseBudget(readEnv('VITE_REDIS_MONTHLY_BUDGET')),
};

export const isRedisConfigured =
  config.upstashRedisUrl !== '' && config.upstashRedisToken !== '';
const isR2Configured = config.audioBaseUrl !== '';

/**
 * Resolve the playable audio URL for a track.
 *
 * Task 3 (30 Nov 2026): the 320 kbps quality option is REMOVED — it
 * was a placebo (audit C-L1): audio128 and audio320 hold the same
 * file on every live track, so the toggle changed nothing. The app
 * serves one quality only (the 128 path). audio320 is still read as
 * a legacy fallback when a track has no audio128 (an old row) — it
 * is never a user choice any more.
 *
 * @param {object} track   Catalog track ({ audio128, audio320 }).
 * @returns {string|null} URL to play, or null when the track has no audio
 *   (sample / coming-soon tracks have audio128/audio320 === null).
 *
 * R2 layout (when VITE_AUDIO_BASE_URL is set): files are stored flat under
 * the base URL by file name, e.g.
 *   <base>/vaazhvinil-orumurayenum.mp3
 * The local path stored on the track (e.g. '/assets/….mp3') is reduced
 * to its file name for the R2 URL. Without R2, the track's local path is
 * returned as-is (served from /public/assets).
 */
export function audioUrl(track) {
  if (!track) return null;
  const localPath = track.audio128 || track.audio320;
  if (!localPath) return null;
  if (!isR2Configured) return localPath;
  const fileName = String(localPath).split('/').filter(Boolean).pop();
  return `${config.audioBaseUrl}/${fileName}`;
}


/**
 * Nandha Music — Supabase client.
 *
 * Created from env config only (see src/lib/config.js). When the
 * Supabase URL/key are absent `supabase` is null and callers must fall
 * back to the local catalog — never crash on it. A missing backend is
 * a misconfiguration: auth fails closed (see src/lib/auth.jsx).
 */
import { createClient } from '@supabase/supabase-js';
import { config } from './config.js';
import { captureApiError } from './posthog.js';

/** True only when a real Supabase URL + anon key are present. */
export const isSupabaseConfigured =
  config.supabaseUrl !== '' && config.supabaseAnonKey !== '';

// 28 Nov 2026 (PR #18): every Supabase call used to go through the
// browser's default fetch, which has NO timeout. On a stalled mobile
// network a REST / auth / storage request never settles, React Query
// (retry: 1, only on rejection) never leaves isLoading, and EVERY
// page stays on skeletons forever — reproduced in the harness with a
// blackholed Supabase (40s+, no content, no error state; the same
// screen the user photographed on his phone). A 10s timeout bounds
// every call: a hung fetch rejects, React Query retries once, then
// the page's honest error/retry state shows. 10s: the REST round-trip
// is ~2s from a fast network and 3–5s on a phone; the signed-audio
// mint (raw fetch, not this client) keeps its own 15s timeout.
export const SUPABASE_FETCH_TIMEOUT_MS = 10_000;

/**
 * fetch with a hard timeout. An incoming signal (supabase-js passes
 * one through for some calls) is honoured too — either abort aborts
 * the request. The timer is always cleared, so a fast fetch leaves
 * no lingering timer behind.
 */

/**
 * API monitoring (16 Dec 2026, owner: oru API kuda miss aga kudathu):
 * every Supabase service call through this client is classified by
 * path and failures capture PostHog api_error (service + status
 * only, throttled in posthog.js). Edge Functions are excluded here
 * — each Edge caller captures its own service name (get-audio-url,
 * redis-cache, delete-account, publish-scheduled), so nothing is
 * double-counted. Expected user errors are not API failures:
 * Auth credential/validation 4xx (wrong password etc.) is skipped;
 * Auth 429/5xx and Database/Storage 4xx/5xx/network are captured.
 */
export function classifySupabaseService(url) {
  const path = String(url || '');
  if (path.includes('/rest/v1/')) return 'supabase-database';
  if (path.includes('/auth/v1/')) return 'supabase-auth';
  if (path.includes('/storage/v1/')) return 'supabase-storage';
  return null; // functions/v1 + anything else: caller-owned capture
}

export function shouldCaptureApiError(service, status) {
  if (!service) return false;
  if (status === null) return true; // network / timeout
  if (status < 400) return false;
  if (service === 'supabase-auth') return status === 429 || status >= 500;
  return true;
}

function captureSupabaseFailure(url, status) {
  try {
    const service = classifySupabaseService(url);
    if (shouldCaptureApiError(service, status)) {
      captureApiError(service, status, status === null ? 'network' : 'http');
    }
  } catch { /* monitoring must never break the call */ }
}

export function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SUPABASE_FETCH_TIMEOUT_MS);
  const incoming = options.signal;
  const onIncomingAbort = () => controller.abort();
  if (incoming) {
    if (incoming.aborted) controller.abort();
    else incoming.addEventListener('abort', onIncomingAbort, { once: true });
  }
  return fetch(url, { ...options, signal: controller.signal })
    .then((res) => {
      if (!res.ok) captureSupabaseFailure(url, res.status);
      return res;
    })
    .catch((err) => {
      // Caller aborts (unmount) are not API failures.
      if (!incoming?.aborted) captureSupabaseFailure(url, null);
      throw err;
    })
    .finally(() => {
    clearTimeout(timer);
    if (incoming) incoming.removeEventListener('abort', onIncomingAbort);
  });
}

/** Supabase client, or null when unconfigured. */
export const supabase = isSupabaseConfigured
  ? createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      global: { fetch: fetchWithTimeout },
    })
  : null;


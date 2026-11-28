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
export function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SUPABASE_FETCH_TIMEOUT_MS);
  const incoming = options.signal;
  const onIncomingAbort = () => controller.abort();
  if (incoming) {
    if (incoming.aborted) controller.abort();
    else incoming.addEventListener('abort', onIncomingAbort, { once: true });
  }
  return fetch(url, { ...options, signal: controller.signal }).finally(() => {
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


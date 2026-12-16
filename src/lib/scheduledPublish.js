// Nandha Music — manual trigger for the publish-scheduled Edge
// Function (item 17, 29 Nov 2026).
//
// The hourly GitHub Actions cron is the normal trigger; this is the
// admin's "Publish due now" button (TracksAdmin). Same contract as
// redisGuard.invokeWriteProxy: the signed-in user's JWT is sent
// explicitly — the function rejects anonymous callers (401) and
// non-admins (403). Never throws: a failed trigger is a UI message,
// not a crash.

import { supabase } from './supabase.js'
import { captureApiError } from './posthog.js'

/**
 * Invoke publish-scheduled. Returns { ok: true, published, count }
 * on success, or { ok: false, error } — 'not-configured' when
 * Supabase is absent, 'not-signed-in' with no session, otherwise the
 * function's error string.
 */
export async function triggerScheduledPublish() {
  if (!supabase) return { ok: false, error: 'not-configured' }
  try {
    let headers
    try {
      const { data } = await supabase.auth.getSession()
      const token = data?.session?.access_token
      if (!token) return { ok: false, error: 'not-signed-in' }
      headers = { Authorization: `Bearer ${token}` }
    } catch {
      return { ok: false, error: 'not-signed-in' }
    }
    const { data, error } = await supabase.functions.invoke('publish-scheduled', {
      body: {},
      headers,
    })
    if (error) { captureApiError('publish-scheduled', error?.context?.status ?? null, 'invoke'); return { ok: false, error: error.message || 'publish-failed' } }
    if (!data?.ok) { captureApiError('publish-scheduled', null, 'not-ok'); return { ok: false, error: data?.error || 'publish-failed' } }
    return { ok: true, published: Array.isArray(data.published) ? data.published : [], count: data.count || 0 }
  } catch (err) {
    captureApiError('publish-scheduled', null, 'network')
    return { ok: false, error: err?.message || 'publish-failed' }
  }
}

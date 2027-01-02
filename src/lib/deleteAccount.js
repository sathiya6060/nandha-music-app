import { config } from './config.js'
import { supabase } from './supabase.js'
import { captureApiError } from './posthog.js'
import { clearLocalData } from './localData.js'

/**
 * Delete account (item 7, 27 Nov 2026): the signed-in account is
 * deleted through the `delete-account` Supabase Edge Function — the
 * client NEVER holds the service_role key. The function verifies the
 * caller's JWT, deletes the user's rows (liked_tracks, followed_artists,
 * playlists + playlist_tracks via cascade) and then the Auth user
 * itself with its own server-side service_role secret.
 *
 * Deploy (Supabase dashboard / CLI — needs a human with dashboard
 * access; the function file lives at
 * supabase/functions/delete-account/index.ts):
 *   1. supabase functions deploy delete-account
 *   2. supabase secrets set SERVICE_ROLE_KEY=<service_role key>
 *      (Dashboard: Edge Functions → Secrets — never in client code,
 *      never in the repo.)
 * Until the function is deployed this returns { ok:false,
 * reason:'not-deployed' } and the UI shows the honest "email us"
 * message instead of faking a deletion.
 *
 * Security/broken-flow fix (2 Jan 2027, gate-rules PR): on a
 * successful deletion the client used to leave the current Supabase
 * session signed in and all local player/library caches (queue,
 * liked, followed, playlists, recent searches, pinned/hidden tracks)
 * untouched. On a shared/public device that meant a "deleted"
 * account's session and cached data stayed live in the browser. Now
 * a successful delete calls supabase.auth.signOut() and
 * clearLocalData() before returning — both run ONLY on ok:true, never
 * on a failed/not-deployed/no-session outcome, because the account
 * was not actually deleted in those cases and the current session
 * must stay intact.
 */
export const DELETE_ACCOUNT_TIMEOUT_MS = 15 * 1000

async function finishSuccessfulDeletion() {
  try {
    await supabase.auth.signOut()
  } catch {
    // Best-effort: the account is already deleted server-side either
    // way; a sign-out failure must not turn a successful deletion
    // into a reported failure.
  }
  try {
    clearLocalData()
  } catch {
    // Same best-effort rationale as above.
  }
  return { ok: true }
}

export async function deleteAccount() {
  if (!config.supabaseUrl || !supabase) return { ok: false, reason: 'not-deployed' }
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  if (!token) return { ok: false, reason: 'no-session' }
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer =
    controller !== null
      ? setTimeout(() => controller.abort(), DELETE_ACCOUNT_TIMEOUT_MS)
      : null
  try {
    const res = await fetch(`${config.supabaseUrl}/functions/v1/delete-account`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      signal: controller?.signal,
    })
    if (res.status === 404) { captureApiError('delete-account', 404, 'not-deployed'); return { ok: false, reason: 'not-deployed' } }
    if (!res.ok) { captureApiError('delete-account', res.status, 'http'); return { ok: false, reason: 'failed' } }
    if (res.status === 204) return await finishSuccessfulDeletion()
    const text = await res.text().catch(() => '')
    if (!text.trim()) return await finishSuccessfulDeletion()
    let body = null
    try {
      body = JSON.parse(text)
    } catch {
      return { ok: false, reason: 'failed' }
    }
    if (body?.ok) return await finishSuccessfulDeletion()
    if (body && typeof body === 'object' && Object.keys(body).length === 0) return await finishSuccessfulDeletion()
    return { ok: false, reason: 'failed' }
  } catch {
    captureApiError('delete-account', null, 'network')
    return { ok: false, reason: 'failed' }
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
}

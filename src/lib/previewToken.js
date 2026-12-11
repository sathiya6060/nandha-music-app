// Nandha Music — draft preview tokens (item 17, 29 Nov 2026).
//
// A preview link is /track/<slug>?preview=<token> where the token is
// a random uuid stored in public.track_preview_tokens (migration
// 013). The token is validated server-side by the SECURITY DEFINER
// RPC validate_preview_token(), which returns the track's preview
// fields only when the token exists and has not expired — tokens can
// never be listed through the client, and an expired link renders an
// expired state instead of the track.
//
// Only the admin or the owning artist may mint a token (RLS on the
// token table); the RPC itself is callable by anon because the token
// IS the credential — exactly like a signed URL.

import { supabase } from './supabase.js'
import { absoluteUrl } from './pageMeta.js'
import { logAdminAction } from './auditLog.js'
import {
  PREVIEW_TOKEN_DAYS_DEFAULT,
  buildPreviewUrl,
  isPreviewExpired,
} from './releaseScheduling.js'

const TOKEN_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Mint a preview token for a draft/scheduled track and return the
 * shareable URL + expiry. Throws when Supabase is not configured or
 * the insert is refused (non-admin, non-owner).
 */
export async function createPreviewLink(trackDbId, slug, { daysValid = PREVIEW_TOKEN_DAYS_DEFAULT } = {}) {
  if (!supabase) throw new Error('Supabase is not configured')
  if (!trackDbId || !slug) throw new Error('A track is required to create a preview link')
  const days = Math.max(1, Math.min(30, Number(daysValid) || PREVIEW_TOKEN_DAYS_DEFAULT))
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
  const { data, error } = await supabase
    .from('track_preview_tokens')
    .insert({ track_id: trackDbId, expires_at: expiresAt })
    .select('token, expires_at')
    .single()
  if (error || !data?.token) {
    throw error || new Error('Could not create a preview link')
  }
  // Review fix (10 Dec 2026, M8): a preview link is a bearer
  // credential to unreleased audio + metadata — audit its creation
  // (best-effort, never throws). The token itself is NEVER logged.
  // 'track.update' + event: the 012/020 CHECK has no preview action.
  // The RPC is admin-only, so an artist's own link is simply not logged.
  void logAdminAction('track.update', 'track', trackDbId, {
    event: 'preview_link',
    slug,
    expires_at: data.expires_at,
  })
  return {
    token: data.token,
    expiresAt: data.expires_at,
    url: buildPreviewUrl(absoluteUrl('/'), slug, data.token),
  }
}

/**
 * Validate a preview token from the URL (?preview=<token>).
 * Returns the preview track object ({ dbId, slug, titleEn, titleTa,
 * artist, genre, cover, coverOg, durationSec, status, releaseDate,
 * previewExpiresAt, isPreview: true }) or null when the token is
 * missing, malformed, unknown or expired. Never throws — an invalid
 * link is a UI state, not a crash.
 */
export async function validatePreviewToken(token) {
  try {
    if (!supabase || !token || !TOKEN_UUID_RE.test(String(token))) return null
    const { data, error } = await supabase.rpc('validate_preview_token', { p_token: token })
    if (error || !Array.isArray(data) || data.length === 0) return null
    const row = data[0]
    if (isPreviewExpired(row.expires_at)) return null
    return {
      dbId: row.track_id,
      id: row.slug,
      slug: row.slug,
      titleEn: row.title_en || '',
      titleTa: row.title_ta || '',
      artistId: null,
      artist: row.artist_name || '',
      composer: '',
      lyricist: '',
      albumId: null,
      album: '',
      genre: row.genre || '',
      language: 'Tamil',
      durationSec: Number(row.duration_sec) || 0,
      audio128: null,
      audio320: null,
      cover: row.cover_url || null,
      coverOg: row.cover_url || null,
      status: row.status || 'draft',
      plays: 0,
      releaseDate: row.release_date || null,
      scheduledAt: null,
      lyricsTa: [],
      lyricsEn: [],
      syncedLyrics: null,
      previewExpiresAt: row.expires_at,
      isPreview: true,
    }
  } catch {
    return null
  }
}

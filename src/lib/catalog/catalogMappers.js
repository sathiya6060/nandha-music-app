// Catalog mappers — DB row -> UI shape (mirrors src/data/catalog.js).
// Split from supabaseCatalog.js (item #11, 29 Nov 2026):
// verbatim move, behaviour identical.

import { cardCoverUrl, smallCoverUrl } from '../coverUrl.js'
import { getTrack as getFallbackTrack, REAL_TRACK_ID } from '../../data/catalog.js'
import { slugify } from './catalogIds.js'

// ---------------------------------------------------------------------------
// Shared-cache privacy (review #8)
// ---------------------------------------------------------------------------
// Migration 026 (P1-17) hides review_note / submitted_by from anon
// (029: from authenticated too). An admin's / owner artist's track
// list carries them (merged from tracks_review_info() ->
// reviewNote / submittedBy), and the guarded 'home' list is cached
// under a SHARED key (Redis, read by every guest device; localStorage
// on a shared device) — so guests got internal review notes and
// submitter uuids. Anything written to a shared cache goes through
// this: the review fields are removed (a published list never needs
// them; the admin/artist screens read their own unguarded queries).
const SHARED_CACHE_PRIVATE_FIELDS = ['reviewNote', 'submittedBy', 'reviewStatus']

export function stripPrivateTrackFields(list) {
  if (!Array.isArray(list)) return list
  return list.map((tr) => {
    if (!tr || typeof tr !== 'object') return tr
    const out = { ...tr }
    for (const k of SHARED_CACHE_PRIVATE_FIELDS) delete out[k]
    return out
  })
}

// ---------------------------------------------------------------------------
// Release gate (P2-21, 10 Dec 2026)
// ---------------------------------------------------------------------------
// RLS lets listeners read every status='published' row, including one
// an admin published with a FUTURE release_date / scheduled_at — so it
// was listed (Home, New releases, album pages, mixes) and playable
// before its release (record_play in 023 already refuses to count
// it). The published lists drop those rows client-side. The release
// calendar is Asia/Kolkata (UTC+05:30, no DST), so "today" is the IST
// date. A missing or unparseable date never hides a row (the server
// treats NULL as released too).
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000
const DATE_PREFIX_RE = /^(\d{4}-\d{2}-\d{2})/

function toMs(now) {
  if (now instanceof Date) return now.getTime()
  if (typeof now === 'number') return now
  return Number.NaN
}

/** Today's date in Asia/Kolkata as 'YYYY-MM-DD' (null for an invalid clock). */
export function kolkataToday(now = new Date()) {
  const ms = toMs(now)
  if (!Number.isFinite(ms)) return null
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10)
}

/**
 * Has this track / album been released at `now`? False when its
 * scheduled_at is still in the future or its release_date is after
 * today's Asia/Kolkata date. Accepts UI shapes (releaseDate,
 * scheduledAt) and raw rows (release_date, scheduled_at).
 */
export function isReleased(item, now = new Date()) {
  if (!item || typeof item !== 'object') return false
  const nowMs = toMs(now)
  if (!Number.isFinite(nowMs)) return true
  const scheduledAt = item.scheduledAt ?? item.scheduled_at ?? null
  if (scheduledAt) {
    const at = new Date(scheduledAt).getTime()
    if (Number.isFinite(at) && at > nowMs) return false
  }
  const releaseDate = item.releaseDate ?? item.release_date ?? null
  if (releaseDate) {
    const match = DATE_PREFIX_RE.exec(String(releaseDate).trim())
    const today = kolkataToday(nowMs)
    if (match && today && match[1] > today) return false
  }
  return true
}

/** Asia/Kolkata calendar day key 'YYYY-MM-DD' (Song of the Day). */
export function kolkataDateKey(now = new Date()) {
  return kolkataToday(now)
}

/** The released subset of a list, in input order (non-arrays pass through). */
export function filterReleased(list, now = new Date()) {
  if (!Array.isArray(list)) return list
  return list.filter((item) => isReleased(item, now))
}

// ---------------------------------------------------------------------------
// Mappers — DB row -> UI shape (mirrors src/data/catalog.js exactly)
// ---------------------------------------------------------------------------
export function mapArtist(row) {
  if (!row) return null
  return {
    id: row.id,
    // B1/H8: the route id is the slug ('nandha-music'); the DB id is
    // a uuid. Expose both so pages can link + resolve either form.
    slug: slugify(row.name) || slugify(row.name_ta) || row.id,
    name: row.name || '',
    nameEn: row.name || '',
    nameTa: row.name_ta || '',
    bioEn: row.bio_en || '',
    bioTa: row.bio_ta || '',
    socials: row.socials && typeof row.socials === 'object' ? row.socials : {},
    photo: null, // artists table has no photo column (see supabaseAdmin.js)
  }
}

export function mapAlbum(row, artistsById = new Map()) {
  if (!row) return null
  const artist = artistsById.get(row.artist_id)
  return {
    id: row.id,
    slug: slugify(row.title_en) || slugify(row.title_ta) || row.id,
    titleEn: row.title_en || '',
    titleTa: row.title_ta || '',
    title: row.title_en || row.title_ta || '',
    artistId: row.artist_id || null,
    artist: artist?.name || '',
    genre: row.genre || '',
    cover: cardCoverUrl(row.cover_url),
    coverSmall: smallCoverUrl(cardCoverUrl(row.cover_url)),
    coverOg: row.cover_url || null,
    releaseDate: row.release_date || null,
    status: row.status || 'draft',
  }
}

export function mapTrack(row, artistsById = new Map(), albumsById = new Map()) {
  if (!row) return null
  const artist = artistsById.get(row.artist_id)
  const album = albumsById.get(row.album_id)
  const track = {
    id: row.slug || row.id,
    slug: row.slug || '',
    dbId: row.id,
    titleEn: row.title_en || '',
    titleTa: row.title_ta || '',
    artistId: row.artist_id || null,
    artist: artist?.name || '',
    composer: row.composer || '',
    lyricist: row.lyricist || '',
    albumId: row.album_id || null,
    album: album ? album.titleTa || album.titleEn || '' : '',
    genre: row.genre || '',
    language: row.language || 'Tamil',
    durationSec: Number(row.duration_sec) || 0,
    // Storage object paths (e.g. 'audio/vaazhvinil-orumurayenum.mp3'),
    // NEVER public URLs — playback mints signed URLs (signedAudio.js).
    audio128: row.audio_128_url || null,
    audio320: row.audio_320_url || null,
    // M1: cards/player get the 800px WebP variant; coverOg keeps the
    // original for OG/social. See src/lib/coverUrl.js.
    cover: cardCoverUrl(row.cover_url),
    coverSmall: smallCoverUrl(cardCoverUrl(row.cover_url)),
    coverOg: row.cover_url || null,
    status: row.status || 'draft',
    // Item 17: artist review queue (013_release_scheduling.sql).
    // NULL on the legacy column list (pre-013) reads as 'approved':
    // admin-created tracks were never pending.
    reviewStatus: row.review_status || 'approved',
    reviewNote: row.review_note || '',
    submittedBy: row.submitted_by || null,
    plays: Number(row.plays) || 0,
    releaseDate: row.release_date || null,
    // M2: hook timing, description and story now come from the DB
    // (002_gapfix_columns.sql) instead of hardcoded values.
    hookStartSec: row.hook_start_sec ?? 0,
    hookDurationSec: row.hook_duration_sec ?? 30,
    description: row.description || '',
    storyTa: row.story || '',
    storyEn: '',
    scheduledAt: row.scheduled_at || null,
    lyricsTa: [],
    lyricsEn: [],
    syncedLyrics: null,
  }
  // The seeded track's story lives only in the static catalog
  // (the real song story, not demo data) until an admin fills the
  // DB columns — carry it over so Discover, Song of the Day and the
  // player story card keep working. DB values win when present;
  // the static copy only fills gaps.
  // Lyrics are DB-owned (lyrics table) — the static catalog carries
  // no lyrics at all, so nothing here can overwrite DB lines
  // (28 Nov 2026: the 4-line placeholder used to overwrite the 40
  // DB lines in the editor, and a save then created a phantom
  // English lyrics row).
  if (track.slug === REAL_TRACK_ID) {
    const fb = getFallbackTrack(REAL_TRACK_ID)
    if (fb) {
      if (!track.storyTa) track.storyTa = fb.storyTa
      if (!track.storyEn) track.storyEn = fb.storyEn
      track.storyCredit = fb.storyCredit
    }
  }
  return track
}

export function mapPlaylist(row, tracksByDbId = new Map(), { releasedOnly = false } = {}) {
  if (!row) return null
  const trackIds = []
  for (const link of row.playlist_tracks || []) {
    const tr = tracksByDbId.get(link.track_id)
    if (tr && (!releasedOnly || (tr.status === 'published' && isReleased(tr)))) trackIds.push(tr.id)
  }
  return {
    id: row.id,
    titleEn: row.title_en || '',
    titleTa: row.title_ta || '',
    title: row.title_en || row.title_ta || '',
    descriptionEn: row.description_en || '',
    descriptionTa: row.description_ta || '',
    description: row.description_en || row.description_ta || '',
    cover: cardCoverUrl(row.cover_url),
    coverSmall: smallCoverUrl(cardCoverUrl(row.cover_url)),
    coverOg: row.cover_url || null,
    trackIds,
    is_curated: row.is_curated === true,
    isCurated: row.is_curated === true,
  }
}

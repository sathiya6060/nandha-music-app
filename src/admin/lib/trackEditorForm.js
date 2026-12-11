// Track editor form helpers — split from TrackEditor.jsx (item #11,
// 29 Nov 2026). Pure functions only: the form shape, the DB-row ->
// form mapping, the save payload, and the small formatting helpers.
// The component keeps all state, effects and JSX; these move here so
// they are unit-testable without rendering the editor.
import { normalizeStatus } from '../../lib/adminStore.js'

function toLocalInput(value) {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export const GENRES = ['Devotional', 'Love', 'Melody', 'Siddhar', 'Sivan']
// Review fix (10 Dec 2026, L1): 'unlisted' is NOT offered — the DB
// status check has no such value, so it was silently stored as
// 'draft' while the editor reported it as saved.
export const STATUS_VALUES = ['draft', 'scheduled', 'published']

export const EMPTY_FORM = {
  titleTa: '',
  titleEn: '',
  artistId: '',
  artist: '',
  featuredArtists: '',
  composer: '',
  lyricist: '',
  albumId: '',
  album: '',
  genre: 'Melody',
  language: 'Tamil',
  releaseDate: '',
  status: 'draft',
  scheduledAt: '',
  hookStartSec: 0,
  hookDurationSec: 30,
  lyricsTa: '',
  lyricsEn: '',
  description: '',
  story: '',
}

// Map a step-validation error code (trackEditorSteps.js) to a message.
export function stepErrorMessage(code, t) {
  switch (code) {
    case 'titleRequired':
      return t('admin.titleRequired')
    case 'artistRequired':
      return t('admin.artistRequired')
    case 'titleTooLong':
      return t('admin.editorTitleTooLong')
    case 'textTooLong':
      return t('admin.editorTextTooLong')
    case 'hookInvalid':
      return t('admin.editorHookInvalid')
    case 'hookBeyondDuration':
      return t('admin.editorHookBeyond')
    case 'audioRequired':
      return t('admin.audioRequired')
    default:
      return ''
  }
}

export function formatBytes(bytes) {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/**
 * Map a loaded track (DB row or local override) onto the editor form.
 * Verbatim from the TrackEditor init effect — including the story
 * field, which used to survive only via spread on edit and could
 * never be set on a new track (L31).
 * @param {Object} existing
 * @returns {Object} form state
 */
export function formFromTrack(existing) {
  return {
    titleTa: existing.titleTa || '',
    titleEn: existing.titleEn || '',
    artistId: existing.artistId || '',
    artist: existing.artist || '',
    featuredArtists: Array.isArray(existing.featuredArtists)
      ? existing.featuredArtists.join(', ')
      : existing.featuredArtists || '',
    composer: existing.composer || '',
    lyricist: existing.lyricist || '',
    albumId: existing.albumId || '',
    album: existing.album || '',
    genre: existing.genre || 'Melody',
    language: existing.language || 'Tamil',
    releaseDate: existing.releaseDate || '',
    status: normalizeStatus(existing.status),
    // FIX (review): DB stores UTC ISO; <input type=datetime-local> needs
    // local "YYYY-MM-DDTHH:mm" or it shows blank on reopen.
    scheduledAt: toLocalInput(existing.scheduledAt),
    hookStartSec: existing.hookStartSec ?? 0,
    hookDurationSec: existing.hookDurationSec ?? 30,
    lyricsTa: Array.isArray(existing.lyricsTa) ? existing.lyricsTa.join('\n') : existing.lyricsTa || '',
    lyricsEn: Array.isArray(existing.lyricsEn) ? existing.lyricsEn.join('\n') : existing.lyricsEn || '',
    description: existing.description || '',
    // L31: the story field — it used to survive only via spread on
    // edit and could never be set on a new track.
    story: existing.storyTa || existing.story || '',
  }
}

/**
 * Build the save payload from the form. Verbatim from handleSave —
 * trims, splits lyrics lines, normalises the status, and carries the
 * audio metadata (the file itself goes to Supabase Storage on save).
 * @param {Object} form editor form state
 * @param {Object|null} existing loaded track (null for a new track)
 * @param {Object} opts
 * @param {boolean} opts.isNew
 * @param {string} opts.effectiveStatus status the save bar chose
 * @param {string|null} opts.coverDataUrl cover data URL (or stored URL)
 * @param {File|null} opts.audioFile newly picked audio file
 * @returns {Object} track payload for saveTrackToSupabase
 */
export function buildTrackPayload(form, existing, { isNew, effectiveStatus, coverDataUrl, audioFile }) {
  return {
    ...(existing || {}),
    id: isNew ? undefined : existing?.id,
    titleTa: form.titleTa.trim(),
    titleEn: form.titleEn.trim(),
    artistId: form.artistId || null,
    artist: form.artist.trim(),
    featuredArtists: form.featuredArtists.split(',').map((s) => s.trim()).filter(Boolean),
    composer: form.composer.trim(),
    lyricist: form.lyricist.trim(),
    albumId: form.albumId || null,
    album: form.album.trim(),
    genre: form.genre,
    language: form.language,
    releaseDate: form.releaseDate || null,
    status: normalizeStatus(effectiveStatus),
    // FIX (review): the picker value is LOCAL time (IST); it was sent
    // as-is and stored as UTC, so releases went out 5h30 late.
    scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : null,
    hookStartSec: Math.max(0, Number(form.hookStartSec) || 0),
    hookDurationSec: Math.max(1, Number(form.hookDurationSec) || 30),
    lyricsTa: form.lyricsTa.split('\n').map((s) => s.trim()).filter(Boolean),
    lyricsEn: form.lyricsEn.split('\n').map((s) => s.trim()).filter(Boolean),
    description: form.description.trim(),
    story: form.story.trim(),
    storyTa: form.story.trim(),
    cover: coverDataUrl,
    plays: existing?.plays || 0,
    // Audio metadata only — the file itself goes to Supabase
    // Storage on save; the record shows what was uploaded.
    audioName: audioFile ? audioFile.name : existing?.audioName || null,
    audioSize: audioFile ? audioFile.size : existing?.audioSize || null,
  }
}

/**
 * Review fix (10 Dec 2026, H2): true when the lyrics fields differ
 * from the form the editor was initialised (or last saved) with. The
 * save writes lyrics only then, so a metadata edit never rewrites the
 * stored lyrics (wiping synced timings) and a failed lyrics read
 * (empty fields) never deletes them.
 * @param {Object} form current editor form
 * @param {Object|null} initialForm form as loaded / last saved
 * @returns {boolean}
 */
export function lyricsChanged(form, initialForm) {
  const base = initialForm || EMPTY_FORM
  return (form?.lyricsTa || '') !== (base.lyricsTa || '') || (form?.lyricsEn || '') !== (base.lyricsEn || '')
}

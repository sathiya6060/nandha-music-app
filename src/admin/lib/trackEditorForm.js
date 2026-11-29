// Track editor form helpers — split from TrackEditor.jsx (item #11,
// 29 Nov 2026). Pure functions only: the form shape, the DB-row ->
// form mapping, the save payload, and the small formatting helpers.
// The component keeps all state, effects and JSX; these move here so
// they are unit-testable without rendering the editor.
import { normalizeStatus } from '../../lib/adminStore.js'

export const GENRES = ['Devotional', 'Love', 'Melody', 'Siddhar', 'Sivan']
export const STATUS_VALUES = ['draft', 'scheduled', 'published', 'unlisted']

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
    scheduledAt: existing.scheduledAt || '',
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
    scheduledAt: form.scheduledAt || null,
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

// Seam tests for the item #11 TrackEditor split — the pure form
// helpers that moved to trackEditorForm.js. The editor's mount
// behaviour is covered by trackEditor.test.js (real render); these pin
// the mapping + payload rules themselves.
import { describe, it, expect } from 'vitest'
import {
  EMPTY_FORM,
  formFromTrack,
  buildTrackPayload,
  formatBytes,
  stepErrorMessage,
  lyricsChanged,
  STATUS_VALUES,
} from '../trackEditorForm.js'

const dbTrack = {
  id: 'vaazhvinil-orumurayenum',
  titleTa: 'வாழ்வினில் ஒருமுறையேனும்',
  titleEn: 'Vaazhvinil Orumurayenum',
  artistId: 'artist-1',
  artist: 'Nandha Music',
  featuredArtists: ['A', 'B'],
  composer: 'Siddha Guruji',
  lyricist: 'Siddha Guruji',
  albumId: 'album-1',
  album: 'Annamalaiyar',
  genre: 'Devotional',
  language: 'Tamil',
  releaseDate: '2026-12-10',
  status: 'published',
  scheduledAt: '',
  hookStartSec: 32,
  hookDurationSec: 25,
  lyricsTa: ['line one', 'line two'],
  lyricsEn: [],
  description: 'A devotional song',
  storyTa: 'The story',
  durationSec: 300,
  plays: 7,
}

describe('formFromTrack', () => {
  it('maps a DB row onto the form, joining lyrics + featured artists', () => {
    const form = formFromTrack(dbTrack)
    expect(form.titleTa).toBe('வாழ்வினில் ஒருமுறையேனும்')
    expect(form.featuredArtists).toBe('A, B')
    expect(form.lyricsTa).toBe('line one\nline two')
    expect(form.story).toBe('The story')
    expect(form.status).toBe('published')
    expect(form.hookStartSec).toBe(32)
  })

  it('falls back to Melody / Tamil / draft defaults for missing fields', () => {
    const form = formFromTrack({ titleEn: 'X' })
    expect(form.genre).toBe('Melody')
    expect(form.language).toBe('Tamil')
    expect(form.hookDurationSec).toBe(30)
    expect(form.lyricsTa).toBe('')
  })

  it('prefers storyTa over story', () => {
    expect(formFromTrack({ storyTa: 'ta', story: 'en' }).story).toBe('ta')
    expect(formFromTrack({ story: 'en' }).story).toBe('en')
  })
})

describe('buildTrackPayload', () => {
  it('trims, splits lyrics, and keeps the DB id on edit', () => {
    const payload = buildTrackPayload(
      {
        ...EMPTY_FORM,
        titleTa: '  Title  ',
        titleEn: 'Title',
        artist: '  Nandha  ',
        featuredArtists: 'A, B ,',
        lyricsTa: 'one\ntwo\n',
        lyricsEn: '',
        status: 'draft',
      },
      dbTrack,
      { isNew: false, effectiveStatus: 'published', coverDataUrl: 'https://x/cover.jpg', audioFile: null },
    )
    expect(payload.id).toBe('vaazhvinil-orumurayenum')
    expect(payload.titleTa).toBe('Title')
    expect(payload.artist).toBe('Nandha')
    expect(payload.featuredArtists).toEqual(['A', 'B'])
    expect(payload.lyricsTa).toEqual(['one', 'two'])
    expect(payload.status).toBe('published')
    expect(payload.cover).toBe('https://x/cover.jpg')
    expect(payload.plays).toBe(7)
    expect(payload.audioName).toBeNull()
  })

  it('drops the id and carries new audio metadata for a new track', () => {
    const file = new File(['x'], 'song.mp3', { type: 'audio/mpeg' })
    const payload = buildTrackPayload(
      { ...EMPTY_FORM, titleEn: 'New', artist: 'Nandha', status: 'draft' },
      null,
      { isNew: true, effectiveStatus: 'draft', coverDataUrl: null, audioFile: file },
    )
    expect(payload.id).toBeUndefined()
    expect(payload.audioName).toBe('song.mp3')
    expect(payload.plays).toBe(0)
  })
})

describe('formatBytes', () => {
  it('formats B / KB / MB and empty for falsy input', () => {
    expect(formatBytes(0)).toBe('')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB')
  })
})

describe('stepErrorMessage', () => {
  const t = (k) => k
  it('maps known codes and returns empty for unknown codes', () => {
    expect(stepErrorMessage('titleRequired', t)).toBe('admin.titleRequired')
    expect(stepErrorMessage('audioRequired', t)).toBe('admin.audioRequired')
    expect(stepErrorMessage('nope', t)).toBe('')
  })
})

// Review fixes (10 Dec 2026): H2 lyrics only on change, L1 no Unlisted.
describe('lyricsChanged', () => {
  it('is false for a metadata-only edit (lyrics untouched)', () => {
    const initial = formFromTrack(dbTrack)
    expect(lyricsChanged({ ...initial, genre: 'Love' }, initial)).toBe(false)
  })

  it('is false when a failed lyrics read left both fields empty and nothing was typed', () => {
    const initial = formFromTrack({ ...dbTrack, lyricsTa: [], lyricsEn: [] })
    expect(lyricsChanged({ ...initial, status: 'published' }, initial)).toBe(false)
  })

  it('is true when either lyrics field changed (including clearing it)', () => {
    const initial = formFromTrack(dbTrack)
    expect(lyricsChanged({ ...initial, lyricsEn: 'new line' }, initial)).toBe(true)
    expect(lyricsChanged({ ...initial, lyricsTa: '' }, initial)).toBe(true)
  })

  it('a new track compares against the empty form', () => {
    expect(lyricsChanged({ ...EMPTY_FORM }, null)).toBe(false)
    expect(lyricsChanged({ ...EMPTY_FORM, lyricsTa: 'x' }, null)).toBe(true)
  })
})

describe('STATUS_VALUES', () => {
  it('offers only statuses the DB can store (no silent Unlisted -> Draft)', () => {
    expect(STATUS_VALUES).toEqual(['draft', 'scheduled', 'published'])
  })
})

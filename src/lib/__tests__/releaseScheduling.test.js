// Item 17 — release scheduling + preview links + slug redirects.
// Pure logic (no Supabase, no DOM): scheduler due-check with mocked
// time, preview-link expiry, slug-redirect lookup, submission
// validation. Written first (TDD RED): the module does not exist yet.
import { describe, it, expect } from 'vitest'
import {
  isDueForPublish,
  selectDueTracks,
  buildPreviewUrl,
  isPreviewExpired,
  resolveOldSlug,
  validateSubmission,
  PREVIEW_TOKEN_DAYS_DEFAULT,
} from '../releaseScheduling.js'

const NOW = new Date('2026-12-10T10:00:00Z')

describe('isDueForPublish', () => {
  it('publishes a scheduled track whose scheduled_at has passed', () => {
    expect(
      isDueForPublish(
        { status: 'scheduled', scheduledAt: '2026-12-10T09:59:00Z', releaseDate: null },
        NOW,
      ),
    ).toBe(true)
  })

  it('publishes a scheduled track due exactly at now (boundary is inclusive)', () => {
    expect(
      isDueForPublish(
        { status: 'scheduled', scheduledAt: '2026-12-10T10:00:00Z', releaseDate: null },
        NOW,
      ),
    ).toBe(true)
  })

  it('does not publish a scheduled track due in the future', () => {
    expect(
      isDueForPublish(
        { status: 'scheduled', scheduledAt: '2026-12-10T10:00:01Z', releaseDate: null },
        NOW,
      ),
    ).toBe(false)
  })

  it('falls back to release_date when scheduled_at is empty', () => {
    expect(
      isDueForPublish({ status: 'scheduled', scheduledAt: null, releaseDate: '2026-12-10' }, NOW),
    ).toBe(true)
    expect(
      isDueForPublish({ status: 'scheduled', scheduledAt: null, releaseDate: '2026-12-11' }, NOW),
    ).toBe(false)
  })

  it('never publishes drafts or already-published tracks', () => {
    expect(
      isDueForPublish({ status: 'draft', scheduledAt: '2026-01-01T00:00:00Z' }, NOW),
    ).toBe(false)
    expect(
      isDueForPublish({ status: 'published', scheduledAt: '2026-01-01T00:00:00Z' }, NOW),
    ).toBe(false)
  })

  it('never publishes on an unparseable date (fail closed, no crash)', () => {
    expect(
      isDueForPublish({ status: 'scheduled', scheduledAt: 'not-a-date' }, NOW),
    ).toBe(false)
    expect(isDueForPublish({ status: 'scheduled' }, NOW)).toBe(false)
    expect(isDueForPublish(null, NOW)).toBe(false)
  })
})

describe('selectDueTracks', () => {
  it('returns only the due scheduled tracks, in input order', () => {
    const tracks = [
      { id: 'a', status: 'scheduled', scheduledAt: '2026-12-09T00:00:00Z' },
      { id: 'b', status: 'scheduled', scheduledAt: '2026-12-11T00:00:00Z' },
      { id: 'c', status: 'draft', scheduledAt: '2026-12-01T00:00:00Z' },
      { id: 'd', status: 'scheduled', scheduledAt: null, releaseDate: '2026-12-10' },
    ]
    expect(selectDueTracks(tracks, NOW).map((t) => t.id)).toEqual(['a', 'd'])
  })

  it('tolerates a non-array input', () => {
    expect(selectDueTracks(null, NOW)).toEqual([])
  })
})

describe('preview links', () => {
  it('builds an absolute track URL carrying the token', () => {
    expect(
      buildPreviewUrl('https://nandhamusic.pages.dev', 'vaazhvinil-orumurayenum', 'tok-123'),
    ).toBe('https://nandhamusic.pages.dev/track/vaazhvinil-orumurayenum?preview=tok-123')
    expect(buildPreviewUrl('https://nandhamusic.pages.dev/', 'x', 't')).toBe(
      'https://nandhamusic.pages.dev/track/x?preview=t',
    )
    // Multiple trailing slashes strip too (S8786 fix — loop, not regex).
    expect(buildPreviewUrl('https://nandhamusic.pages.dev///', 'x', 't')).toBe(
      'https://nandhamusic.pages.dev/track/x?preview=t',
    )
  })

  it('defaults preview tokens to 7 days', () => {
    expect(PREVIEW_TOKEN_DAYS_DEFAULT).toBe(7)
  })

  it('treats an expired token as expired and a live one as live', () => {
    expect(isPreviewExpired('2026-12-10T09:59:59Z', NOW)).toBe(true)
    expect(isPreviewExpired('2026-12-10T10:00:00Z', NOW)).toBe(true)
    expect(isPreviewExpired('2026-12-10T10:00:01Z', NOW)).toBe(false)
    expect(isPreviewExpired(null, NOW)).toBe(true)
    expect(isPreviewExpired('garbage', NOW)).toBe(true)
  })
})

describe('resolveOldSlug', () => {
  const redirects = [
    { old_slug: 'old-name', track_id: 'uuid-1' },
    { old_slug: 'very-old-name', track_id: 'uuid-2' },
  ]

  it('resolves a renamed slug to the track uuid', () => {
    expect(resolveOldSlug(redirects, 'old-name')).toBe('uuid-1')
  })

  it('returns null for a slug with no redirect (a real 404)', () => {
    expect(resolveOldSlug(redirects, 'never-existed')).toBeNull()
    expect(resolveOldSlug([], 'old-name')).toBeNull()
    expect(resolveOldSlug(null, 'old-name')).toBeNull()
  })
})

describe('validateSubmission', () => {
  const good = {
    titleEn: 'New Song',
    titleTa: '',
    artistId: '11111111-2222-3333-4444-555555555555',
    audioFile: { name: 'song.mp3', type: 'audio/mpeg' },
  }

  it('accepts a complete submission', () => {
    expect(validateSubmission(good)).toEqual([])
  })

  it('accepts a Tamil-only title', () => {
    expect(validateSubmission({ ...good, titleEn: '', titleTa: 'புதிய பாடல்' })).toEqual([])
  })

  it('requires a title in at least one language', () => {
    expect(validateSubmission({ ...good, titleEn: '  ', titleTa: '' })).toContain('title')
  })

  it('requires an artist', () => {
    expect(validateSubmission({ ...good, artistId: '' })).toContain('artist')
  })

  it('requires an mp3 audio file', () => {
    expect(validateSubmission({ ...good, audioFile: null })).toContain('audio')
    expect(validateSubmission({ ...good, audioFile: { name: 'cover.png', type: 'image/png' } })).toContain('audio')
    expect(validateSubmission({ ...good, audioFile: { name: 'song.MP3', type: '' } })).toEqual([])
  })
})

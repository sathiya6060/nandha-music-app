import { describe, expect, it } from 'vitest'
import { envValue, parseRestBodyText } from './encodeHlsHelpers.mjs'

describe('envValue', () => {
  it('uses the trimmed value when set', () => {
    expect(envValue('  nandha-music-audio  ', 'fallback')).toBe('nandha-music-audio')
  })

  it.each([undefined, null, '', '   ', '\n\t'])('falls back for %j', (raw) => {
    expect(envValue(raw, 'fallback')).toBe('fallback')
  })

  it('trims the fallback and stays empty when both are blank', () => {
    expect(envValue('', '  fallback  ')).toBe('fallback')
    expect(envValue('')).toBe('')
    expect(envValue(' ', '  ')).toBe('')
  })
})

describe('parseRestBodyText', () => {
  it.each(['', '   ', '\n', null, undefined])('returns null for empty body %j', (text) => {
    expect(parseRestBodyText(text)).toBeNull()
  })

  it('parses a JSON body read as text', () => {
    expect(parseRestBodyText('[{"track_id":"abc"}]')).toEqual([{ track_id: 'abc' }])
    expect(parseRestBodyText(' {"ok":true} ')).toEqual({ ok: true })
  })

  it('still throws on a non-JSON body', () => {
    expect(() => parseRestBodyText('not json')).toThrow()
  })
})

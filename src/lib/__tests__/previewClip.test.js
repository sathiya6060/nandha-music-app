// Guest 5 s preview clip (P1-3, 10 Dec 2026): frame-level MP3 cut in
// the admin's browser. Synthetic MPEG frames are built here — a header
// plus a zero body of the exact computed frame length — so the cut,
// the ID3 skip, the Xing drop and the garbage rejection are checked
// without any real audio file.
import { describe, it, expect } from 'vitest'
import {
  cutMp3Frames,
  makePreviewClip,
  parseFrameHeader,
  id3v2TagSize,
  MAX_PREVIEW_BYTES,
} from '../admin/previewClip.js'

// MPEG-1 Layer III, 128 kbps, 44.1 kHz, joint stereo:
// FF FB 90 64 (no padding, 417 bytes) / FF FB 92 64 (padding, 418).
// 1152 samples / 44100 Hz = 26.12 ms per frame.
const V1_FRAME_SEC = 1152 / 44100

function v1Frame(padded) {
  const length = padded ? 418 : 417
  const bytes = new Uint8Array(length)
  bytes.set([0xff, 0xfb, padded ? 0x92 : 0x90, 0x64])
  return bytes
}

// MPEG-2 Layer III, 64 kbps, 22.05 kHz: FF F3 80 64 -> 72*64000/22050
// = 208 bytes; 576 samples / 22050 Hz = 26.12 ms per frame.
function v2Frame() {
  const bytes = new Uint8Array(208)
  bytes.set([0xff, 0xf3, 0x80, 0x64])
  return bytes
}

function concat(parts) {
  const total = parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(total)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

function v1Stream(count) {
  const frames = []
  for (let i = 0; i < count; i++) frames.push(v1Frame(i % 2 === 1))
  return frames
}

function id3Tag(bodySize) {
  // Syncsafe size: 7 bits per byte.
  const tag = new Uint8Array(10 + bodySize)
  tag.set([
    0x49, 0x44, 0x33, 0x03, 0x00, 0x00,
    (bodySize >> 21) & 0x7f, (bodySize >> 14) & 0x7f, (bodySize >> 7) & 0x7f, bodySize & 0x7f,
  ])
  return tag
}

// Frames needed to reach >= 5 s at 26.12 ms each: 191 frames = 4.989 s,
// 192 frames = 5.016 s.
const FRAMES_FOR_5S = 192

describe('parseFrameHeader / id3v2TagSize', () => {
  it('computes MPEG-1 L3 128k/44.1k frame lengths 417 / 418', () => {
    expect(parseFrameHeader(v1Frame(false), 0)).toMatchObject({ length: 417, sampleRate: 44100, samples: 1152 })
    expect(parseFrameHeader(v1Frame(true), 0)).toMatchObject({ length: 418 })
  })

  it('computes MPEG-2 L3 64k/22.05k frame length 208 with 576 samples', () => {
    expect(parseFrameHeader(v2Frame(), 0)).toMatchObject({ length: 208, sampleRate: 22050, samples: 576 })
  })

  it('refuses Layer I/II, free-format and reserved headers', () => {
    expect(parseFrameHeader(new Uint8Array([0xff, 0xfd, 0x90, 0x64]), 0)).toBeNull() // Layer II
    expect(parseFrameHeader(new Uint8Array([0xff, 0xfb, 0x00, 0x64]), 0)).toBeNull() // free format
    expect(parseFrameHeader(new Uint8Array([0xff, 0xfb, 0xf0, 0x64]), 0)).toBeNull() // bad bitrate
    expect(parseFrameHeader(new Uint8Array([0xff, 0xfb, 0x9c, 0x64]), 0)).toBeNull() // bad sample rate
    expect(parseFrameHeader(new Uint8Array([0xff, 0xeb, 0x90, 0x64]), 0)).toBeNull() // reserved version
  })

  it('reads the syncsafe ID3v2 size (header + body)', () => {
    expect(id3v2TagSize(id3Tag(300), 0)).toBe(310)
    expect(id3v2TagSize(v1Frame(false), 0)).toBe(0)
  })
})

describe('cutMp3Frames', () => {
  it('cuts a CBR stream at the first frame boundary >= 5 s', () => {
    const frames = v1Stream(300)
    const cut = cutMp3Frames(concat(frames).buffer, 5)
    expect(cut).not.toBeNull()
    expect(cut.frames).toBe(FRAMES_FOR_5S)
    expect(cut.durationSec).toBeGreaterThanOrEqual(5)
    expect(cut.durationSec).toBeLessThan(5 + V1_FRAME_SEC)
    expect(cut.bytes.length).toBe(concat(frames.slice(0, FRAMES_FOR_5S)).length)
    expect([...cut.bytes.subarray(0, 2)]).toEqual([0xff, 0xfb])
  })

  it('honours a different length (2 s)', () => {
    const cut = cutMp3Frames(concat(v1Stream(300)).buffer, 2)
    expect(cut.frames).toBe(Math.ceil(2 / V1_FRAME_SEC))
  })

  it('skips a leading ID3v2 tag — the clip holds frames only', () => {
    const frames = v1Stream(300)
    const input = concat([id3Tag(1234), ...frames])
    const cut = cutMp3Frames(input.buffer, 5)
    expect(cut.frames).toBe(FRAMES_FOR_5S)
    expect(cut.bytes[0]).toBe(0xff)
    expect(cut.bytes.length).toBe(concat(frames.slice(0, FRAMES_FOR_5S)).length)
  })

  it('drops the Xing/Info header frame (it carries the full track frame count)', () => {
    const xing = v1Frame(false)
    // MPEG-1 stereo: side info is 32 bytes after the 4-byte header.
    xing.set([0x58, 0x69, 0x6e, 0x67], 36) // "Xing"
    const frames = v1Stream(300)
    const cut = cutMp3Frames(concat([xing, ...frames]).buffer, 5)
    expect(cut.frames).toBe(FRAMES_FOR_5S)
    expect(cut.bytes.length).toBe(concat(frames.slice(0, FRAMES_FOR_5S)).length)
    expect([...cut.bytes.subarray(36, 40)]).not.toEqual([0x58, 0x69, 0x6e, 0x67])
  })

  it('is VBR-safe: duration is summed per frame across mixed bitrates', () => {
    // Alternate 128 kbps (417 B) and 320 kbps (1044 B, FF FB E0 64).
    const hi = new Uint8Array(1044)
    hi.set([0xff, 0xfb, 0xe0, 0x64])
    const frames = []
    for (let i = 0; i < 300; i++) frames.push(i % 2 ? hi : v1Frame(false))
    const cut = cutMp3Frames(concat(frames).buffer, 5)
    expect(cut.frames).toBe(FRAMES_FOR_5S)
    expect(cut.bytes.length).toBe(96 * 417 + 96 * 1044)
  })

  it('handles MPEG-2 Layer III (576 samples per frame)', () => {
    const frames = Array.from({ length: 300 }, () => v2Frame())
    const cut = cutMp3Frames(concat(frames).buffer, 5)
    expect(cut.frames).toBe(FRAMES_FOR_5S)
    expect(cut.bytes.length).toBe(FRAMES_FOR_5S * 208)
  })

  it('returns every frame of a track shorter than the clip length', () => {
    const cut = cutMp3Frames(concat(v1Stream(50)).buffer, 5)
    expect(cut.frames).toBe(50)
    expect(cut.durationSec).toBeCloseTo(50 * V1_FRAME_SEC, 6)
  })

  it('resyncs over junk bytes between frames (junk is not copied)', () => {
    const frames = v1Stream(300)
    const junk = new Uint8Array(37).fill(0x11)
    const input = concat([...frames.slice(0, 10), junk, ...frames.slice(10)])
    const cut = cutMp3Frames(input.buffer, 5)
    expect(cut.frames).toBe(FRAMES_FOR_5S)
    expect(cut.bytes.length).toBe(concat(frames.slice(0, FRAMES_FOR_5S)).length)
  })

  it('returns null (never throws) on garbage, empty or missing input', () => {
    const garbage = new Uint8Array(50000)
    for (let i = 0; i < garbage.length; i++) garbage[i] = (i * 31) % 251 // never 0xFF
    expect(cutMp3Frames(garbage.buffer, 5)).toBeNull()
    expect(cutMp3Frames(new TextEncoder().encode('<html>not audio</html>').buffer, 5)).toBeNull()
    expect(cutMp3Frames(new ArrayBuffer(0), 5)).toBeNull()
    expect(cutMp3Frames(null, 5)).toBeNull()
    expect(cutMp3Frames(concat(v1Stream(10)).buffer, 0)).toBeNull()
    // An ID3 tag with nothing after it.
    expect(cutMp3Frames(id3Tag(100).buffer, 5)).toBeNull()
  })

  it('refuses a lone stray sync not confirmed by a following frame', () => {
    const input = new Uint8Array(5000)
    input.set([0xff, 0xfb, 0x90, 0x64], 100) // valid-looking header, junk after
    expect(cutMp3Frames(input.buffer, 5)).toBeNull()
  })

  it('never produces a clip above the 1 MB server limit', () => {
    const cut = cutMp3Frames(concat(v1Stream(300)).buffer, 3600)
    expect(cut.bytes.length).toBeLessThanOrEqual(MAX_PREVIEW_BYTES)
  })
})

describe('makePreviewClip', () => {
  it('returns an audio/mpeg Blob of the first 5 s of an MP3 file', async () => {
    const frames = v1Stream(300)
    const file = new Blob([id3Tag(2048), concat(frames)], { type: 'audio/mpeg' })
    const clip = await makePreviewClip(file, 5)
    expect(clip).not.toBeNull()
    expect(clip.type).toBe('audio/mpeg')
    expect(clip.size).toBe(concat(frames.slice(0, FRAMES_FOR_5S)).length)
  })

  it('returns null for a non-MP3 file type and for unparseable MP3 bytes', async () => {
    expect(await makePreviewClip(new Blob([concat(v1Stream(300))], { type: 'audio/wav' }))).toBeNull()
    expect(await makePreviewClip(new Blob(['not audio'], { type: 'audio/mpeg' }))).toBeNull()
    expect(await makePreviewClip(null)).toBeNull()
  })
})

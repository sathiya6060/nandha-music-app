// Guest 5-second preview clip — cut IN THE ADMIN'S BROWSER at upload
// time (P1-3, 10 Dec 2026; decision A: no server-side ffmpeg).
//
// get-audio-url action "preview" signs previews/<file>-preview.mp3
// (Tigris) or falls back to the public Supabase "previews" bucket, but
// nothing created that file for new tracks, so guests heard nothing.
// This module produces the clip; adminUploads.uploadPreviewClip()
// stores it and adminTracks.saveTrackToSupabase() wires the two up.
//
// How: an MP3 is a sequence of self-contained MPEG audio frames, so
// the first N seconds can be cut WITHOUT re-encoding — skip the ID3v2
// tag, then walk the frames, reading each header's bitrate / sample
// rate / padding to get its byte length, and add samplesPerFrame /
// sampleRate per frame until the clip is >= N seconds. Per-frame
// arithmetic keeps VBR files exact. MPEG-1 / MPEG-2 / MPEG-2.5
// Layer III only; anything else (WAV, M4A, FLAC, Layer I/II, garbage)
// returns null — the caller reports "no preview" instead of guessing.
//
// The Xing / Info / VBRI header frame (a silent first frame that
// carries the WHOLE track's frame count) is dropped: kept in a 5 s
// clip it would make browsers report the full song's duration.
//
// Pure + never throws: cutMp3Frames() works on an ArrayBuffer (unit
// tested in src/lib/__tests__/previewClip.test.js); makePreviewClip()
// only adds the File/Blob reading around it.

export const PREVIEW_SECONDS = 5
// Must match get-audio-url's MAX_PREVIEW_BYTES (1 MB). 5 s at the
// largest Layer III frame (MPEG-1, 320 kbps, 32 kHz: 1441 bytes per
// 36 ms) is ~200 KB, so a real clip is always far below this.
export const MAX_PREVIEW_BYTES = 1024 * 1024
// Bytes read after the ID3 tag: room for the clip plus junk/resync.
const MAX_SCAN_BYTES = MAX_PREVIEW_BYTES + 64 * 1024
// How far to scan for the next frame sync after junk bytes.
const MAX_RESYNC_BYTES = 64 * 1024

// Layer III bitrates (kbps) by index 0..14 (0 = free format, refused).
const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
const BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
// Sample rates by version id (bits 4-3 of byte 1): 0 = MPEG-2.5,
// 1 = reserved, 2 = MPEG-2, 3 = MPEG-1.
const SAMPLE_RATES = {
  0: [11025, 12000, 8000],
  2: [22050, 24000, 16000],
  3: [44100, 48000, 32000],
}

/**
 * Size in bytes of a leading ID3v2 tag (header + body + optional
 * footer), or 0 when the bytes do not start with one. The body size is
 * a 28-bit "syncsafe" integer (7 bits per byte).
 */
export function id3v2TagSize(bytes, offset = 0) {
  if (!bytes || bytes.length < offset + 10) return 0
  if (bytes[offset] !== 0x49 || bytes[offset + 1] !== 0x44 || bytes[offset + 2] !== 0x33) return 0
  const major = bytes[offset + 3]
  const flags = bytes[offset + 5]
  const s6 = bytes[offset + 6]
  const s7 = bytes[offset + 7]
  const s8 = bytes[offset + 8]
  const s9 = bytes[offset + 9]
  if (major === 0xff || bytes[offset + 4] === 0xff) return 0
  if ((s6 | s7 | s8 | s9) & 0x80) return 0 // not syncsafe -> not a real tag
  const body = (s6 << 21) | (s7 << 14) | (s8 << 7) | s9
  const footer = major >= 4 && flags & 0x10 ? 10 : 0
  return 10 + body + footer
}

/**
 * Parse a 4-byte MPEG audio frame header at `offset`. Returns
 * { version, sampleRate, samples, length, mono } for a valid Layer III
 * header, else null.
 */
export function parseFrameHeader(bytes, offset) {
  if (!bytes || offset < 0 || offset + 4 > bytes.length) return null
  const b0 = bytes[offset]
  const b1 = bytes[offset + 1]
  const b2 = bytes[offset + 2]
  const b3 = bytes[offset + 3]
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return null
  const version = (b1 >> 3) & 0x03
  if (version === 1) return null // reserved
  const layer = (b1 >> 1) & 0x03
  if (layer !== 1) return null // Layer III only
  const bitrateIndex = (b2 >> 4) & 0x0f
  if (bitrateIndex === 0 || bitrateIndex === 15) return null // free / bad
  const rateIndex = (b2 >> 2) & 0x03
  if (rateIndex === 3) return null
  const padding = (b2 >> 1) & 0x01
  const isV1 = version === 3
  const bitrate = (isV1 ? BITRATES_V1_L3 : BITRATES_V2_L3)[bitrateIndex] * 1000
  const sampleRate = SAMPLE_RATES[version][rateIndex]
  const samples = isV1 ? 1152 : 576
  // Layer III: length = samples/8 * bitrate / sampleRate + padding
  // (144 * br / sr for MPEG-1, 72 * br / sr for MPEG-2/2.5).
  const length = Math.floor(((samples / 8) * bitrate) / sampleRate) + padding
  if (!Number.isFinite(length) || length < 4) return null
  const mono = ((b3 >> 6) & 0x03) === 3
  return { version, sampleRate, samples, length, mono }
}

function asciiAt(bytes, offset, text) {
  if (offset < 0 || offset + text.length > bytes.length) return false
  for (let i = 0; i < text.length; i++) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false
  }
  return true
}

/** true when the frame at `offset` is a Xing / Info / VBRI header frame. */
function isVbrHeaderFrame(bytes, offset, header) {
  const sideInfo = header.version === 3 ? (header.mono ? 17 : 32) : header.mono ? 9 : 17
  const tagAt = offset + 4 + sideInfo
  return (
    asciiAt(bytes, tagAt, 'Xing') ||
    asciiAt(bytes, tagAt, 'Info') ||
    asciiAt(bytes, offset + 4 + 32, 'VBRI')
  )
}

/**
 * A frame is accepted when its header is valid, it fits in the buffer,
 * it matches the stream's version + sample rate (when known), and the
 * NEXT frame (if the buffer holds one) also starts with a valid header
 * — a stray 0xFFE sync inside audio data then cannot start a clip.
 */
function frameAt(bytes, offset, stream) {
  const header = parseFrameHeader(bytes, offset)
  if (!header) return null
  if (stream && (header.version !== stream.version || header.sampleRate !== stream.sampleRate)) {
    return null
  }
  if (offset + header.length > bytes.length) return null
  const next = offset + header.length
  // The first frame must be confirmed by the next header, unless it
  // ends the data exactly (a one-frame input).
  if (!stream && next !== bytes.length) {
    const following = parseFrameHeader(bytes, next)
    if (
      !following ||
      following.version !== header.version ||
      following.sampleRate !== header.sampleRate
    ) {
      return null
    }
  }
  return header
}

function findFrame(bytes, from, stream, limit) {
  const end = Math.min(bytes.length - 4, from + limit)
  for (let i = from; i <= end; i++) {
    if (bytes[i] === 0xff && frameAt(bytes, i, stream)) return i
  }
  return -1
}

/**
 * Cut the first `seconds` of an MP3 at the frame level.
 * @param {ArrayBuffer|Uint8Array} arrayBuffer the MP3 bytes (or a prefix of them)
 * @param {number} [seconds=5]
 * @returns {{ bytes: Uint8Array, durationSec: number, frames: number } | null}
 *   null for non-MP3 / unparseable input. A file (or prefix) shorter
 *   than `seconds` yields every frame it has. Never throws.
 */
export function cutMp3Frames(arrayBuffer, seconds = PREVIEW_SECONDS) {
  try {
    if (!arrayBuffer) return null
    const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer)
    const target = Number(seconds)
    if (!(target > 0) || bytes.length < 4) return null

    let offset = id3v2TagSize(bytes, 0)
    if (offset >= bytes.length) return null
    offset = findFrame(bytes, offset, null, MAX_RESYNC_BYTES)
    if (offset < 0) return null
    const first = frameAt(bytes, offset, null)
    if (!first) return null
    const stream = { version: first.version, sampleRate: first.sampleRate }

    // Drop the Xing/Info/VBRI frame (full-track metadata, silent).
    if (isVbrHeaderFrame(bytes, offset, first)) offset += first.length

    const segments = []
    let total = 0
    let duration = 0
    let frames = 0
    while (duration < target && offset + 4 <= bytes.length) {
      let header = frameAt(bytes, offset, stream)
      if (!header) {
        // Junk between frames: resync within a bounded window; stop
        // at the end of the data or when no frame follows.
        const next = findFrame(bytes, offset + 1, stream, MAX_RESYNC_BYTES)
        if (next < 0) break
        offset = next
        header = frameAt(bytes, offset, stream)
        if (!header) break
      }
      if (total + header.length > MAX_PREVIEW_BYTES) break
      const last = segments[segments.length - 1]
      if (last && last[1] === offset) last[1] = offset + header.length
      else segments.push([offset, offset + header.length])
      total += header.length
      duration += header.samples / header.sampleRate
      frames += 1
      offset += header.length
    }
    if (frames === 0) return null

    const out = new Uint8Array(total)
    let at = 0
    for (const [start, end] of segments) {
      out.set(bytes.subarray(start, end), at)
      at += end - start
    }
    return { bytes: out, durationSec: duration, frames }
  } catch {
    return null
  }
}

async function readBytes(file, start, end) {
  if (typeof file.slice === 'function') {
    const part = file.slice(start, end)
    if (part && typeof part.arrayBuffer === 'function') return new Uint8Array(await part.arrayBuffer())
  }
  if (typeof file.arrayBuffer === 'function') {
    return new Uint8Array(await file.arrayBuffer()).subarray(start, end)
  }
  return null
}

function looksLikeMp3File(file) {
  const type = String(file?.type || '').toLowerCase().split(';')[0].trim()
  const name = String(file?.name || '').toLowerCase()
  if (type === 'audio/mpeg' || type === 'audio/mp3' || type === 'audio/x-mp3') return true
  // Some OSes give an MP3 no MIME type; trust the extension then.
  return !type && name.endsWith('.mp3')
}

/**
 * Build the guest preview clip for an audio file.
 * @param {File|Blob} file the admin's chosen audio file
 * @param {number} [seconds=5]
 * @returns {Promise<Blob|null>} an audio/mpeg Blob of the first
 *   `seconds`, or null for a non-MP3 / unreadable file. Never throws.
 */
export async function makePreviewClip(file, seconds = PREVIEW_SECONDS) {
  try {
    if (!file || !looksLikeMp3File(file)) return null
    // Read only what is needed: the ID3 header first (cover art can
    // make the tag megabytes long), then a bounded window after it.
    const head = await readBytes(file, 0, 10)
    if (!head) return null
    const skip = id3v2TagSize(head, 0)
    const chunk = await readBytes(file, skip, skip + MAX_SCAN_BYTES)
    if (!chunk) return null
    const cut = cutMp3Frames(chunk, seconds)
    if (!cut || cut.bytes.length === 0 || cut.bytes.length > MAX_PREVIEW_BYTES) return null
    if (typeof Blob === 'undefined') return null
    return new Blob([cut.bytes], { type: 'audio/mpeg' })
  } catch {
    return null
  }
}

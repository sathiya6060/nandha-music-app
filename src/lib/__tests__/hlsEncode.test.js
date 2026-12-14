// Proves the encode step end to end with the real ffmpeg: segments are
// encrypted (unreadable without the key) and decrypt with the returned
// key/IV to valid mp3-in-TS. Skipped where ffmpeg is not installed.
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createDecipheriv } from 'node:crypto'
import { buildKeyInfo, encodeHls, KEY_URI_PLACEHOLDER } from '../../../scripts/lib/hlsEncode.mjs'

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0

function makeMp3() {
  const r = spawnSync(
    'ffmpeg',
    ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=14', '-c:a', 'libmp3lame', '-b:a', '96k', '-f', 'mp3', 'pipe:1'],
    { maxBuffer: 20 * 1024 * 1024 },
  )
  return new Uint8Array(r.stdout)
}

describe('buildKeyInfo', () => {
  it('writes URI placeholder, key file and IV on three lines', () => {
    expect(buildKeyInfo('key.bin', 'ab'.repeat(16))).toBe(`${KEY_URI_PLACEHOLDER}\nkey.bin\n${'ab'.repeat(16)}\n`)
  })
})

describe('encodeHls', () => {
  it('rejects missing/tiny input', async () => {
    await expect(encodeHls(null)).rejects.toThrow('missing or too small')
    await expect(encodeHls(new Uint8Array(10))).rejects.toThrow('missing or too small')
  })

  it.skipIf(!hasFfmpeg)('produces an encrypted VOD that only the key can read', async () => {
    const out = await encodeHls(makeMp3())
    expect(out.keyHex).toMatch(/^[0-9a-f]{32}$/)
    expect(out.playlist).toContain('METHOD=AES-128')
    expect(out.playlist).not.toContain(out.keyHex) // key never in the playlist
    expect(out.segments.length).toBeGreaterThanOrEqual(2)
    const seg = out.segments[0].bytes
    // Encrypted payload is a multiple of the AES block and not valid MPEG-TS (0x47 sync).
    expect(seg.length % 16).toBe(0)
    expect(seg[0]).not.toBe(0x47)
    const d = createDecipheriv('aes-128-cbc', Buffer.from(out.keyHex, 'hex'), Buffer.from(out.ivHex, 'hex'))
    const plain = Buffer.concat([d.update(seg), d.final()])
    expect(plain[0]).toBe(0x47) // MPEG-TS sync byte after decrypt
    expect(plain[188]).toBe(0x47)
  })
})

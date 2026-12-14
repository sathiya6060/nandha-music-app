// HLS + AES-128 encoder for ONE mp3 (no CLI path arguments: the input is
// bytes in memory, ffmpeg works inside a private temp directory).
//
// The mp3 frames are copied (no re-encode, no quality loss) into 6 s
// MPEG-TS segments, each AES-128-CBC encrypted by ffmpeg with a fresh
// random key and IV. The playlist's key URI is a fixed placeholder; the
// get-audio-url Edge Function swaps it at playback time, so the key is
// never written to the bucket.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const KEY_URI_PLACEHOLDER = 'hls-key://track'
export const SEGMENT_SECONDS = 6

/** The three-line key-info file ffmpeg's -hls_key_info_file expects. */
export function buildKeyInfo(keyFilePath, ivHex) {
  return `${KEY_URI_PLACEHOLDER}\n${keyFilePath}\n${ivHex}\n`
}

function runFfmpeg(args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/ffmpeg', args, { cwd, stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000) })
    child.on('error', reject)
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${stderr}`)),
    )
  })
}

/**
 * Encode mp3 bytes. Returns the playlist text, the encrypted segments and
 * the key/IV (hex). Throws when the output is not a complete, encrypted VOD.
 */
export async function encodeHls(mp3Bytes) {
  if (!(mp3Bytes instanceof Uint8Array) || mp3Bytes.length < 1024) {
    throw new Error('encodeHls: mp3 bytes missing or too small')
  }
  const dir = await mkdtemp(join(tmpdir(), 'nandha-hls-'))
  try {
    const key = randomBytes(16)
    const keyHex = key.toString('hex')
    const ivHex = randomBytes(16).toString('hex')
    await writeFile(join(dir, 'in.mp3'), mp3Bytes)
    await writeFile(join(dir, 'key.bin'), key)
    await writeFile(join(dir, 'keyinfo.txt'), buildKeyInfo('key.bin', ivHex))
    await runFfmpeg(
      [
        '-nostdin', '-loglevel', 'error', '-y',
        '-i', 'in.mp3',
        '-vn', '-c:a', 'copy',
        '-f', 'hls',
        '-hls_time', String(SEGMENT_SECONDS),
        '-hls_playlist_type', 'vod',
        '-hls_segment_type', 'mpegts',
        '-hls_key_info_file', 'keyinfo.txt',
        '-hls_segment_filename', 'seg-%03d.ts',
        'index.m3u8',
      ],
      dir,
    )
    const playlist = await readFile(join(dir, 'index.m3u8'), 'utf8')
    if (!playlist.includes('#EXT-X-ENDLIST') || !playlist.includes(`URI="${KEY_URI_PLACEHOLDER}"`)) {
      throw new Error('encodeHls: playlist is not a complete encrypted VOD')
    }
    const names = (await readdir(dir)).filter((n) => /^seg-\d{3,}\.ts$/.test(n)).sort()
    if (names.length === 0) throw new Error('encodeHls: no segments produced')
    const segments = []
    for (const name of names) segments.push({ name, bytes: await readFile(join(dir, name)) })
    return { playlist, segments, keyHex, ivHex }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

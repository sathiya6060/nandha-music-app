// Permanent Tigris audio contract (7 Dec 2026).
// Private objects only: guests sign previews, signed-in users sign
// full songs, Admin/artist uploads use exact-key signed PUTs, and no
// Tigris secret or permanent audio URL enters the client bundle.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { storageUpload } = vi.hoisted(() => ({
  storageUpload: vi.fn(async () => ({ error: null })),
}))

vi.mock('../config.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    config: {
      ...actual.config,
      supabaseUrl: 'https://example.supabase.co',
      supabaseAnonKey: 'test-anon-key',
    },
  }
})

vi.mock('../supabase.js', () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { access_token: 'test-user-jwt' } },
      }),
    },
    storage: {
      from: () => ({ upload: storageUpload }),
    },
  },
}))

import { uploadAudio, uploadSubmissionAudio } from '../admin/adminUploads.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const read = (rel) => readFileSync(path.join(root, rel), 'utf8')

function sourceFiles(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const file = path.join(dir, entry)
    if (statSync(file).isDirectory()) {
      if (entry !== '__tests__') out.push(...sourceFiles(file))
    } else if (/\.(js|jsx)$/.test(entry)) {
      out.push(file)
    }
  }
  return out
}

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

const file = { name: 'song.mp3', type: 'audio/mpeg', size: 1234 }

beforeEach(() => {
  storageUpload.mockClear()
  vi.unstubAllGlobals()
})

describe('Admin Tigris upload path', () => {
  it('uploads direct to the exact signed Tigris key and verifies it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({
        provider: 'tigris',
        path: 'audio/new-song.mp3',
        url: 'https://signed.example/upload',
        contentType: 'audio/mpeg',
        size: file.size,
      }))
      .mockResolvedValueOnce({ ok: true, status: 200 })
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        provider: 'tigris',
        path: 'audio/new-song.mp3',
      }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(uploadAudio(file, 'new-song')).resolves.toBe('audio/new-song.mp3')
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      action: 'upload-url',
      kind: 'admin',
      slug: 'new-song',
      size: file.size,
      contentType: 'audio/mpeg',
    })
    expect(fetchMock.mock.calls[1][0]).toBe('https://signed.example/upload')
    expect(fetchMock.mock.calls[1][1].method).toBe('PUT')
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).action).toBe('verify-upload')
    expect(storageUpload).not.toHaveBeenCalled()
  })

  it('uses the authenticated Edge proxy to Tigris if direct PUT is blocked', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({
        provider: 'tigris',
        path: 'audio/new-song.mp3',
        url: 'https://signed.example/upload',
        contentType: 'audio/mpeg',
        size: file.size,
      }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse({
        ok: true,
        provider: 'tigris',
        path: 'audio/new-song.mp3',
      }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(uploadAudio(file, 'new-song')).resolves.toBe('audio/new-song.mp3')
    expect(fetchMock.mock.calls[2][0]).toContain('/functions/v1/get-audio-url')
    expect(fetchMock.mock.calls[2][1].headers['x-nandha-upload-kind']).toBe('admin')
    expect(storageUpload).not.toHaveBeenCalled()
  })

  it('artist submission key is server-derived under submissions/<uid>/', async () => {
    const path = 'audio/submissions/user-1/artist-song.mp3'
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({
        provider: 'tigris',
        path,
        url: 'https://signed.example/upload',
        contentType: 'audio/mpeg',
        size: file.size,
      }))
      .mockResolvedValueOnce({ ok: true, status: 200 })
      .mockResolvedValueOnce(jsonResponse({ ok: true, provider: 'tigris', path }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      uploadSubmissionAudio(file, 'artist-song', 'user-1'),
    ).resolves.toBe(path)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).kind).toBe('submission')
    expect(storageUpload).not.toHaveBeenCalled()
  })

  it('only falls back to Supabase when Edge explicitly says not configured', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({
      provider: 'supabase',
      path: 'audio/new-song.mp3',
    }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(uploadAudio(file, 'new-song')).resolves.toBe('audio/new-song.mp3')
    expect(storageUpload).toHaveBeenCalledOnce()
  })
})

describe('Tigris security source contract', () => {
  it('client source has no Tigris secret, permanent bucket URL or public preview URL', () => {
    const offenders = sourceFiles(path.join(root, 'src')).filter((filePath) => {
      const text = readFileSync(filePath, 'utf8')
      return (
        /TIGRIS_[A-Z_]*SECRET/.test(text) ||
        text.includes(['nandha-music-audio.t3', 'tigrisfiles.io'].join('.')) ||
        text.includes('/storage/v1/object/public/previews/')
      )
    })
    expect(offenders).toEqual([])
  })

  it('Edge Function fixes bucket/host, short expiry and preview-only guest key', () => {
    const edge = read('supabase/functions/get-audio-url/index.ts')
    expect(edge).toContain('const TIGRIS_BUCKET = "nandha-music-audio"')
    expect(edge).toContain('const TIGRIS_HOST = "nandha-music-audio.t3.tigrisfiles.io"')
    expect(edge).toContain('const SIGNED_URL_EXPIRY_AUTH_SECONDS = 60')
    expect(edge).toContain('const PREVIEW_URL_EXPIRY_SECONDS = 30')
    expect(edge).toContain('const key = `previews/${previewFile}`')
    expect(edge).toContain('"response-cache-control": "private, no-store"')
    // SigV4 canonical order is byte/codepoint order. localeCompare
    // puts response-* before X-Amz-* and Tigris rejects the signature.
    expect(edge).not.toContain('localeCompare')
    expect(edge).toContain('.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))')
    expect(edge).not.toMatch(/console\.(log|error)\([^\n]*(signedUrl|secretAccessKey|credentials)/)
  })

  it('catalog mapper keeps object paths, never signed/permanent audio URLs', () => {
    const mapper = read('src/lib/catalog/catalogMappers.js')
    expect(mapper).toContain('audio128: row.audio_128_url || null')
    expect(mapper).not.toContain('X-Amz-Signature')
    expect(mapper).not.toContain('t3.tigrisfiles.io')
  })

  it('service worker does not cache cross-origin Tigris audio', () => {
    const sw = read('public/sw.js')
    expect(sw).not.toContain('t3.tigrisfiles.io')
    expect(sw).toContain("!url.origin.includes('supabase.co')")
  })
})

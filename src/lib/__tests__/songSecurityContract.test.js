// Song-protection contract (9-10 Dec 2026 security fixes). Source-level
// checks so a refactor cannot silently re-open these holes.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8')

describe('song security', () => {
  it('service worker never serves pinned full songs to a direct request', () => {
    const sw = read('public/sw.js')
    const block = sw.indexOf("startsWith('/pinned-audio/')")
    const audio = sw.indexOf('if (isAudioRequest(request))')
    expect(block).toBeGreaterThan(-1)
    expect(block).toBeLessThan(audio)
  })
  it('sign-out clears offline audio', () => {
    expect(read('src/player/PlayerContext.jsx')).toMatch(/clearAudioCache\(\)/)
  })
  it('audio function verifies the JWT server-side', () => {
    expect(read('supabase/functions/get-audio-url/index.ts')).toMatch(/auth\s*\.getUser\(token\)/)
  })
  it('Verify JWT stays on for every edge function', () => {
    const toml = read('supabase/config.toml')
    for (const fn of ['get-audio-url', 'redis-cache', 'publish-scheduled', 'delete-account']) {
      expect(toml).toContain(`[functions.${fn}]`)
    }
    expect(toml).not.toMatch(/verify_jwt\s*=\s*false/)
  })
  it('shared links never carry the preview token', () => {
    expect(read('src/pages/Track.jsx')).not.toMatch(/const url = typeof window !== 'undefined' \? window\.location\.href/)
  })
  it('login and signup forward the CAPTCHA token', () => {
    const auth = read('src/lib/AuthProvider.jsx')
    expect(auth).toMatch(/signInEmail = async \(email, password, captchaToken\)/)
    expect(auth).toMatch(/signUpEmail = async \(email, password, captchaToken\)/)
  })
})

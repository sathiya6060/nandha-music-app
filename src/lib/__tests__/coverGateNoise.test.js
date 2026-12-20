import { describe, expect, it } from 'vitest'
import { isKnownNoise } from '../../../e2e/cover-gate-noise.js'

describe('preview cover gate Turnstile noise', () => {
  it('accepts challenge-platform console output only on authentication routes', () => {
    expect(isKnownNoise(
      '/signup',
      'console warning: No available adapters. @ https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/turnstile/widget',
    )).toBe(true)
    expect(isKnownNoise(
      '/login?mode=signup',
      'console debug: retry details @ https://brunhild.challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/i/widget',
    )).toBe(true)
  })

  it('accepts only the observed PAT 401 and challenge-host DNS failure', () => {
    expect(isKnownNoise(
      '/signup',
      'http 401: https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/pat/probe',
    )).toBe(true)
    expect(isKnownNoise(
      '/signup',
      'requestfailed: https://brunhild.challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/i/probe net::ERR_NAME_NOT_RESOLVED',
    )).toBe(true)
  })

  it('does not suppress app errors, unrelated challenge responses, or noise on public routes', () => {
    expect(isKnownNoise(
      '/signup',
      'console error: signup submit failed @ https://nandhamusic.pages.dev/assets/Login.js',
    )).toBe(false)
    expect(isKnownNoise(
      '/discover',
      'console warning: No available adapters. @ https://challenges.cloudflare.com/cdn-cgi/challenge-platform/widget',
    )).toBe(false)
    expect(isKnownNoise(
      '/signup',
      'http 500: https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/g/pat/probe',
    )).toBe(false)
    expect(isKnownNoise(
      '/signup',
      'requestfailed: https://api.example.com/data net::ERR_NAME_NOT_RESOLVED',
    )).toBe(false)
  })
})

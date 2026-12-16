// Legal pages (item 15): /privacy names every processor (Supabase,
// Cloudflare, Upstash, analytics-when-consented) and the in-app
// rights; /cookies lists the audited storage keys and says plainly
// that the app sets no HTTP cookies of its own.
import { describe, it, expect, beforeEach } from 'vitest'
import { installDom } from '../../../lib/__tests__/testHelpers.js'

async function renderLegal(PageComponent, path = '/') {
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter } = await import('react-router-dom')

  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(h(MemoryRouter, { initialEntries: [path] }, h(PageComponent)))
  })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50))
  })
  return {
    container,
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    },
  }
}

beforeEach(() => {
  installDom('https://nandhamusic.pages.dev/')
})

describe('legal pages (item 15)', () => {
  it('/privacy lists every processor and the in-app rights', async () => {
    const { default: Privacy } = await import('../Privacy.jsx')
    const rendered = await renderLegal(Privacy)
    try {
      const text = rendered.container.textContent
      expect(text).toContain('Supabase')
      expect(text).toContain('Cloudflare')
      expect(text).toContain('Upstash')
      expect(text).toMatch(/Analytics and monitoring — only if you agree/)
      expect(text).toContain('Export my data')
      expect(text).toContain('Delete account')
      expect(text).toContain('Change cookie choices')
      expect(text).toContain('16 December 2026')
      // Review #10 (10 Dec 2026): synced search history is disclosed
      // (what we collect, Supabase, export).
      expect(text).toMatch(/recent searches are kept on your device[\s\S]*signed in[\s\S]*saved to our servers/)
      expect(text).toMatch(/followed\s+artists, playlists and recent searches, so they sync/)
      expect(text).toMatch(/playlists, recent searches and\s+device settings/)
    } finally {
      await rendered.cleanup()
    }
  })

  // P1-18 (10 Dec 2026): the copy said "no analytics provider is live
  // yet" and "we do not embed ... analytics beacons", and never named
  // Sentry, Cloudflare Turnstile or Tigris — all of which the code uses
  // (src/lib/monitoring.js, src/components/TurnstileWidget.jsx,
  // src/lib/signedAudio.js, src/lib/analytics.js + the CSP).
  it('/privacy discloses every service the code uses, with no false claims', async () => {
    const { default: Privacy } = await import('../Privacy.jsx')
    const rendered = await renderLegal(Privacy, '/privacy')
    try {
      const text = rendered.container.textContent.replace(/\s+/g, ' ')
      for (const name of [
        'Supabase',
        'Cloudflare Pages',
        'Cloudflare Turnstile',
        'challenges.cloudflare.com',
        'Tigris',
        'Upstash Redis',
        'Sentry',
        'PostHog',
        'eu.i.posthog.com',
      ]) {
        expect(text, name).toContain(name)
      }
      // Sentry: scrubbed, no recording, not consent-gated (honestly said).
      expect(text).toMatch(/cleaned of email addresses, passwords, sign-in tokens and keys/)
      expect(text).toContain('no screen or session recording')
      expect(text).toContain('whether or not you accept the cookie banner')
      // Analytics/monitoring (PR #115): consent-gated SDK, anonymous,
      // masked clicks, no session recording, no search words/email/id.
      expect(text).toContain('no analytics code is even downloaded until you accept the cookie banner')
      expect(text).toContain('all visible text and element attributes masked out')
      expect(text).toContain('never the words')
      expect(text).toContain('never sends your email, your account id')
      expect(text).toContain('no screen or session recording')
      expect(text).toContain('stores nothing on your device and sets no cookie')
      // Third-party scripts: Turnstile (auth) + PostHog (post-consent).
      expect(text).toContain('The only third-party scripts the app ever loads are Cloudflare Turnstile')
      // The old false statements must not come back.
      expect(text).not.toContain('no analytics provider is live yet')
      expect(text).not.toMatch(/do not embed[^.]*analytics beacons/)
      // The Tamil summary names the services too.
      expect(text).toMatch(/Sentry[^.]*PostHog \(EU\)/)
    } finally {
      await rendered.cleanup()
    }
  })

  it('legal pages set their own tab title and canonical link (P2-22)', async () => {
    const { default: Privacy } = await import('../Privacy.jsx')
    const rendered = await renderLegal(Privacy, '/privacy')
    try {
      expect(document.title).toBe('Privacy Policy | Nandha Music')
      expect(document.querySelector('link[rel="canonical"]').getAttribute('href')).toBe(
        'https://nandhamusic.pages.dev/privacy',
      )
    } finally {
      await rendered.cleanup()
    }
    // Leaving the page restores the site default title.
    expect(document.title).toBe('Nandha Music | Tamil Devotional, Love & Melody Songs')
  })

  it('/cookies lists the audited keys and no HTTP cookies of our own', async () => {
    const { default: Cookies } = await import('../Cookies.jsx')
    const rendered = await renderLegal(Cookies)
    try {
      const text = rendered.container.textContent
      expect(text).toContain('no HTTP cookies of our own')
      for (const key of [
        'nandha-consent',
        'nandha-liked',
        'nandha-user-playlists',
        'nandha-recent-searches',
        'nandha-player-queue',
        'nandha-lang-v2',
        'nandha-audio-v2',
      ]) {
        expect(text).toContain(key)
      }
      expect(text).toContain('sb-<project-ref>-auth-token')
      // P1-18: sessionStorage is used (pwa.js) — listed, not denied;
      // declining is not "changes nothing" (it keeps analytics off);
      // Turnstile is named as the one third-party script.
      expect(text).toContain('nandha-update-resume')
      expect(text).toContain('nandha-sw-update-reload-at')
      expect(text).not.toContain('use no sessionStorage')
      expect(text).not.toContain('changes nothing')
      expect(text).toContain('Cloudflare Turnstile')
      expect(text).toContain('PostHog')
      expect(text).not.toMatch(/no third-party\s+analytics/)
    } finally {
      await rendered.cleanup()
    }
  })
})

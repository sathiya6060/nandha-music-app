// Legal pages (item 15): /privacy names every processor (Supabase,
// Cloudflare, Upstash, analytics-when-consented) and the in-app
// rights; /cookies lists the audited storage keys and says plainly
// that the app sets no HTTP cookies of its own.
import { describe, it, expect, beforeEach } from 'vitest'
import { installDom } from '../../../lib/__tests__/testHelpers.js'

async function renderLegal(PageComponent) {
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter } = await import('react-router-dom')

  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(h(MemoryRouter, null, h(PageComponent)))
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
      expect(text).toMatch(/Analytics — only if you agree/)
      expect(text).toContain('Export my data')
      expect(text).toContain('Delete account')
      expect(text).toContain('Change cookie choices')
      expect(text).toContain('29 November 2026')
    } finally {
      await rendered.cleanup()
    }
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
    } finally {
      await rendered.cleanup()
    }
  })
})

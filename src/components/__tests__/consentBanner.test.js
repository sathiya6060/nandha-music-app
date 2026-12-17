// ConsentBanner (item 15): the banner shows only until a choice is
// recorded (with timestamp + version), stays hidden on reload, and
// re-appears when Settings clears the record.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { installDom } from '../../lib/__tests__/testHelpers.js'

vi.mock('../../lib/i18n.js', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    useI18n: () => ({ lang: 'en', setLang: () => {}, t: (k) => k, tp: (k) => k, locales: ['en'] }),
  }
})

vi.mock('../../player/usePlayer.js', () => ({
  usePlayer: () => ({ previewEnded: false, notice: null }),
}))

import { CONSENT_KEY } from '../../lib/consent.js'

async function renderBanner() {
  // beforeEach already installed a fresh jsdom (with localStorage);
  // do NOT reinstall here — tests seed the consent record before
  // rendering, and a fresh DOM would wipe it.
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter } = await import('react-router-dom')
  const { default: ConsentBanner } = await import('../../components/ConsentBanner.jsx')

  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(h(MemoryRouter, null, h(ConsentBanner)))
  })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50))
  })
  const accept = () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === 'consent.accept')
  const decline = () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === 'consent.decline')
  return {
    act,
    container,
    accept,
    decline,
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
  localStorage.clear()
})

describe('ConsentBanner (item 15)', () => {
  it('shows on first visit (no record)', async () => {
    const rendered = await renderBanner()
    try {
      expect(rendered.accept()).not.toBeUndefined()
      expect(rendered.decline()).not.toBeUndefined()
    } finally {
      await rendered.cleanup()
    }
  })

  it('Accept records a versioned choice and hides the banner', async () => {
    const rendered = await renderBanner()
    try {
      await rendered.act(async () => {
        rendered.accept().click()
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.container.querySelector('.consent-banner')).toBeNull()
      const record = JSON.parse(localStorage.getItem(CONSENT_KEY))
      expect(record.choice).toBe('accepted')
      expect(record.version).toBe(1)
      expect(Date.parse(record.timestamp)).not.toBeNaN()
    } finally {
      await rendered.cleanup()
    }
  })

  it('Decline records the same shape with declined', async () => {
    const rendered = await renderBanner()
    try {
      await rendered.act(async () => {
        rendered.decline().click()
        await new Promise((r) => setTimeout(r, 50))
      })
      const record = JSON.parse(localStorage.getItem(CONSENT_KEY))
      expect(record.choice).toBe('declined')
      expect(record.version).toBe(1)
    } finally {
      await rendered.cleanup()
    }
  })

  it('stays hidden when a record already exists (no re-ask)', async () => {
    localStorage.setItem(
      CONSENT_KEY,
      JSON.stringify({ choice: 'accepted', timestamp: new Date().toISOString(), version: 1 }),
    )
    const rendered = await renderBanner()
    try {
      expect(rendered.container.querySelector('.consent-banner')).toBeNull()
    } finally {
      await rendered.cleanup()
    }
  })

  it('stays hidden for a legacy plain-string record', async () => {
    localStorage.setItem(CONSENT_KEY, 'declined')
    const rendered = await renderBanner()
    try {
      expect(rendered.container.querySelector('.consent-banner')).toBeNull()
    } finally {
      await rendered.cleanup()
    }
  })

  it('re-appears when the record is cleared (Settings change)', async () => {
    localStorage.setItem(
      CONSENT_KEY,
      JSON.stringify({ choice: 'accepted', timestamp: new Date().toISOString(), version: 1 }),
    )
    const rendered = await renderBanner()
    try {
      expect(rendered.container.querySelector('.consent-banner')).toBeNull()
      const { clearConsent } = await import('../../lib/consent.js')
      await rendered.act(async () => {
        clearConsent()
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(rendered.accept()).not.toBeUndefined()
    } finally {
      await rendered.cleanup()
    }
  })
})

// D1 (30 Nov 2026, mobile UI fix): the banner publishes its own height
// as --consent-banner-h so .main can reserve room for it — the 91px
// overlap on the Song-of-the-Day Play button at 390px came from having
// no reservation at all. jsdom reports offsetHeight 0, so the tests
// define it on the banner element, then fire the observer / resize.
describe('ConsentBanner height reservation (D1)', () => {
  const bannerHeightVar = () =>
    document.documentElement.style.getPropertyValue('--consent-banner-h')

  function setBannerHeight(rendered, px) {
    const banner = rendered.container.querySelector('.consent-banner')
    expect(banner).not.toBeNull()
    Object.defineProperty(banner, 'offsetHeight', { value: px, configurable: true })
    return banner
  }

  it('publishes height + 12px via ResizeObserver and clears it on Accept', async () => {
    const roInstances = []
    class FakeResizeObserver {
      constructor(cb) {
        this.cb = cb
        roInstances.push(this)
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = FakeResizeObserver
    const rendered = await renderBanner()
    try {
      setBannerHeight(rendered, 92)
      await rendered.act(async () => {
        roInstances.forEach((ro) => ro.cb())
        await new Promise((r) => setTimeout(r, 10))
      })
      expect(bannerHeightVar()).toBe('104px')
      await rendered.act(async () => {
        rendered.accept().click()
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(bannerHeightVar()).toBe('0px')
    } finally {
      await rendered.cleanup()
      delete globalThis.ResizeObserver
    }
  })

  it('falls back to a window resize listener when ResizeObserver is absent', async () => {
    // jsdom has no ResizeObserver — this is the default path.
    expect(typeof ResizeObserver).toBe('undefined')
    const rendered = await renderBanner()
    try {
      setBannerHeight(rendered, 92)
      await rendered.act(async () => {
        window.dispatchEvent(new Event('resize'))
        await new Promise((r) => setTimeout(r, 10))
      })
      expect(bannerHeightVar()).toBe('104px')
    } finally {
      await rendered.cleanup()
    }
  })
})

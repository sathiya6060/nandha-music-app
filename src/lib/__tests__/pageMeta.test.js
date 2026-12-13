// Per-route meta URLs (S7) — absoluteUrl() unit tests.
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { installDom } from './testHelpers.js'
import {
  absoluteUrl,
  DEFAULT_IMAGE,
  SITE_URL,
  getDefaultImage,
  setPageMeta,
  resetPageMeta,
  setJsonLd,
  removeJsonLd,
} from '../pageMeta.js'

afterEach(() => {
  delete globalThis.localStorage
})

describe('absoluteUrl', () => {
  it('absolutizes a relative cover path against the live site', () => {
    expect(absoluteUrl('/assets/vaazhvinil-cover-800.webp')).toBe(
      `${SITE_URL}/assets/vaazhvinil-cover-800.webp`,
    )
  })

  it('handles a path without a leading slash', () => {
    expect(absoluteUrl('assets/vaazhvinil-cover.jpg')).toBe(
      `${SITE_URL}/assets/vaazhvinil-cover.jpg`,
    )
  })

  it('passes an absolute URL through unchanged', () => {
    const url = 'https://cdn.example.com/cover.jpg'
    expect(absoluteUrl(url)).toBe(url)
  })

  it('falls back to the default OG image when there is no cover', () => {
    expect(absoluteUrl()).toBe(DEFAULT_IMAGE)
    expect(absoluteUrl('')).toBe(DEFAULT_IMAGE)
    expect(absoluteUrl(null)).toBe(DEFAULT_IMAGE)
  })

  it('the site URL is the live Cloudflare Pages domain', () => {
    expect(SITE_URL).toBe('https://nandhamusic.pages.dev')
    expect(DEFAULT_IMAGE).toBe(`${SITE_URL}/assets/nandha-og.jpg`)
  })
})

describe('getDefaultImage', () => {
  it('returns the brand OG card when no preview image is saved', () => {
    expect(getDefaultImage()).toBe(DEFAULT_IMAGE)
  })

  it('returns the admin-chosen preview image from Site Settings', () => {
    globalThis.localStorage = {
      getItem: (key) =>
        key === 'nandha-site-settings'
          ? JSON.stringify({ previewImage: '/assets/vaazhvinil-cover.jpg' })
          : null,
    }
    expect(getDefaultImage()).toBe(`${SITE_URL}/assets/vaazhvinil-cover.jpg`)
  })

  it('passes an absolute saved preview URL through unchanged', () => {
    const url = 'https://example.com/cover-800.jpg'
    globalThis.localStorage = {
      getItem: () => JSON.stringify({ previewImage: url }),
    }
    expect(getDefaultImage()).toBe(url)
  })

  it('falls back to the brand OG card on corrupt saved settings', () => {
    globalThis.localStorage = { getItem: () => '{not json' }
    expect(getDefaultImage()).toBe(DEFAULT_IMAGE)
  })
})

describe('setPageMeta canonical + JSON-LD (P-M1/P-M4, full audit batch 2)', () => {
  beforeEach(() => {
    installDom('https://nandhamusic.pages.dev/')
  })

  afterEach(() => {
    delete globalThis.localStorage
  })

  it('sets a self-referencing canonical per route and restores the root on reset', () => {
    setPageMeta({ title: 'Search', url: '/search' })
    const link = document.querySelector('link[rel="canonical"]')
    expect(link).toBeTruthy()
    expect(link.getAttribute('href')).toBe(`${SITE_URL}/search`)
    expect(document.title).toBe('Search | Nandha Music')
    resetPageMeta()
    expect(document.querySelector('link[rel="canonical"]').getAttribute('href')).toBe(
      `${SITE_URL}`,
    )
    expect(document.title).toBe('Nandha Music | Tamil Devotional, Love & Melody Songs')
  })

  it('creates the canonical link when the document has none', () => {
    document.querySelector('link[rel="canonical"]')?.remove()
    expect(document.querySelector('link[rel="canonical"]')).toBeNull()
    setPageMeta({ title: 'Discover', url: '/discover' })
    expect(document.querySelector('link[rel="canonical"]').getAttribute('href')).toBe(
      `${SITE_URL}/discover`,
    )
  })

  it('sets route JSON-LD, replaces it on a second call, and removes it on reset', () => {
    setJsonLd({ '@type': 'MusicRecording', name: 'Marakka Mudiyuma' })
    let scripts = document.querySelectorAll('script[data-nandha-jsonld]')
    expect(scripts).toHaveLength(1)
    expect(JSON.parse(scripts[0].textContent)).toMatchObject({
      '@type': 'MusicRecording',
      name: 'Marakka Mudiyuma',
    })
    setJsonLd({ '@type': 'MusicRecording', name: 'Malaiyoram' })
    scripts = document.querySelectorAll('script[data-nandha-jsonld]')
    expect(scripts).toHaveLength(1)
    expect(JSON.parse(scripts[0].textContent).name).toBe('Malaiyoram')
    removeJsonLd()
    expect(document.querySelector('script[data-nandha-jsonld]')).toBeNull()
  })

  it('resetPageMeta removes the dynamic JSON-LD', () => {
    setJsonLd({ '@type': 'MusicRecording', name: 'Vaazhvinil Orumurayenum' })
    expect(document.querySelector('script[data-nandha-jsonld]')).toBeTruthy()
    resetPageMeta()
    expect(document.querySelector('script[data-nandha-jsonld]')).toBeNull()
  })
})

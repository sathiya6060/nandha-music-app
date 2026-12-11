// Track editor regression test (28 Nov 2026).
//
// The editor crashed deterministically on mount — for new AND existing
// tracks — because useUnsavedGuard called react-router's useBlocker,
// which throws "useBlocker must be used within a data router" in this
// app's <BrowserRouter> setup (App.jsx). The public track page was
// fine; only the editor mounts that hook. These tests render the REAL
// TrackEditor (new + edit) in jsdom with mocked data hooks and fail
// if the mount throws again — a node-only test suite cannot catch
// render crashes, so this file is the guard. jsdom is a devDependency
// for these render tests; nothing about it ships to the browser.
import { describe, it, expect, vi } from 'vitest'
import { installDom } from '../../lib/__tests__/testHelpers.js'

// Mutable mock state (one file, one module registry): each test sets
// the track the mocked useTrack returns before rendering.
const mockTrackState = vi.hoisted(() => ({ track: null, loading: false }))

vi.mock('../../lib/supabaseCatalog.js', () => ({
  useTrack: () => ({
    data: mockTrackState.track,
    isLoading: mockTrackState.loading,
    refetch: vi.fn(),
  }),
  useAlbums: () => ({
    data: [
      {
        id: 'bc0a6b06-9aa2-48e5-a2e5-3cdd1737a462',
        titleTa: 'மலையோரம் வீசிய காற்றே',
        titleEn: 'Malaiyoram Veesiya Kaatre (Original Motion Picture Soundtrack)',
      },
    ],
    isLoading: false,
    refetch: vi.fn(),
  }),
  useArtists: () => ({
    data: [{ id: '24f966e7-6182-4ee9-aab8-668b64ff96c0', name: 'Nandha Music', nameEn: 'Nandha Music' }],
    isLoading: false,
    refetch: vi.fn(),
  }),
  getCatalogSource: () => 'supabase',
}))

vi.mock('../../lib/auth.jsx', () => ({
  useAuth: () => ({
    user: { email: 'officialnandhamusic@gmail.com' },
    role: 'admin',
    isAdmin: true,
    loading: false,
    signOut: async () => {},
  }),
}))

vi.mock('../../lib/i18n.js', () => ({
  useI18n: () => ({
    lang: 'en',
    setLang: () => {},
    t: (k) => k,
    tp: (k) => k,
    locales: ['en', 'ta', 'hi'],
  }),
}))

vi.mock('../../lib/toast.jsx', () => ({ useToast: () => () => {} }))

// Signed preview mint: the editor mints a signed URL for the stored
// audio when the Preview hook step opens (the raw private-bucket path
// can never play). Mocked so no Edge Function call happens in jsdom.
const mockSignedAudio = vi.hoisted(() => ({ previewUrl: 'https://example.test/preview.mp3' }))

vi.mock('../../lib/signedAudio.js', () => ({
  resolvePlayableUrl: async () => mockSignedAudio.previewUrl,
}))

// P1-3: the save result is swappable so the guest-preview status line
// can be checked. Writes stay disabled unless a test enables them.
const mockSave = vi.hoisted(() => ({ enabled: false, result: {}, calls: 0 }))

vi.mock('../../lib/supabaseAdmin.js', () => ({
  supabaseWritesEnabled: () => mockSave.enabled,
  saveTrackToSupabase: async () => {
    mockSave.calls += 1
    return mockSave.result
  },
  adminErrorMessage: () => 'err',
  validateAudioFile: () => {},
  validateCoverFile: () => {},
  withTimeout: (p) => p,
  SAVE_TIMEOUT_MS: 180000,
}))

vi.mock('../../lib/adminStore.js', async () => {
  const { mockAdminStoreBase } = await import('../../lib/__tests__/testHelpers.js')
  return mockAdminStoreBase()
})

// The mapped Malaiyoram row (shape of mapTrack output for the live
// Supabase row, slug malaiyoram-veesiya-kaatre) — the edit case loads
// this through the mocked useTrack.
const MALAIYORAM_TRACK = {
  id: 'malaiyoram-veesiya-kaatre',
  slug: 'malaiyoram-veesiya-kaatre',
  dbId: '8e0efaed-0b28-4c12-b3bb-f7bffc9cd4ab',
  titleEn: 'Malaiyoram Veesiya Kaatre',
  titleTa: 'மலையோரம் வீசிய காற்றே',
  artistId: '24f966e7-6182-4ee9-aab8-668b64ff96c0',
  artist: 'Nandha Music',
  composer: '',
  lyricist: '',
  albumId: 'bc0a6b06-9aa2-48e5-a2e5-3cdd1737a462',
  album: 'Malaiyoram Veesiya Kaatre (Original Motion Picture Soundtrack)',
  genre: 'Love',
  language: 'Tamil',
  durationSec: 351,
  audio128: 'audio/malaiyoram-veesiya-kaatre.mp3',
  audio320: 'audio/malaiyoram-veesiya-kaatre.mp3',
  cover: 'https://qldhyzgpxuzpsymongvf.supabase.co/storage/v1/object/public/covers/malaiyoram-veesiya-kaatre-cover-800.jpg',
  status: 'published',
  plays: 11,
  releaseDate: null,
  hookStartSec: 63,
  hookDurationSec: 12,
  description: '',
  storyTa: '',
  storyEn: '',
  scheduledAt: null,
  lyricsTa: [],
  lyricsEn: [],
}

async function renderEditor(route, { beforeMount, media = false } = {}) {
  installDom(`https://nandhamusic.pages.dev${route}`, { media })
  if (beforeMount) beforeMount()
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter, Routes, Route } = await import('react-router-dom')
  const { default: TrackEditor } = await import('../TrackEditor.jsx')

  // A fresh element on every render — re-rendering the SAME element
  // object makes React bail out (identical props), so the mocked
  // hook's new data would never be read.
  const renderTree = () =>
    h(
      MemoryRouter,
      { initialEntries: [route] },
      h(
        Routes,
        null,
        h(Route, { path: '/admin/tracks/new', element: h(TrackEditor) }),
        h(Route, { path: '/admin/tracks/:id/edit', element: h(TrackEditor) }),
      ),
    )
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(renderTree())
  })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50))
  })
  return {
    container,
    act,
    // Re-render the tree after the mocked hook state changes —
    // simulates the DB row arriving after the fallback.
    rerender: async () => {
      await act(async () => {
        root.render(renderTree())
      })
      await act(async () => {
        await new Promise((r) => setTimeout(r, 50))
      })
    },
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    },
  }
}

function clickStep(container, act, labelKey) {
  const btn = [...container.querySelectorAll('button')].find((b) =>
    b.textContent.includes(labelKey),
  )
  if (!btn) throw new Error(`step tab ${labelKey} not found`)
  return act(async () => {
    btn.click()
  })
}

// The lyrics textareas carry no name attribute — select by label.
function textareaFor(container, labelKey) {
  const label = [...container.querySelectorAll('label')].find((l) =>
    l.textContent.includes(labelKey),
  )
  return label?.querySelector('textarea') ?? null
}

// The DB's 40 Tamil lines for Vaazhvinil (live row, 28 Nov 2026).
const DB_LYRICS_TA = [
  'வாழ்வினில் ஒருமுறையேனும்',
  'அந்த மலையை சுற்றிவர வேண்டும்',
  'வாழ்க்கையின் நோக்கமும் புரியும்',
  'அண்ணாமலையானின் பேரருளும் கிடைக்கும்',
  ...Array.from({ length: 36 }, (_, i) => `DB Tamil line ${i + 5}`),
]

// The mapped DB row for Vaazhvinil (shape of mapTrack output for
// the live Supabase row, id 02bf3f77-0b5c-4dfc-8d68-030ff076d47e).
const VAAZHVINIL_DB_TRACK = {
  id: 'vaazhvinil-orumurayenum',
  slug: 'vaazhvinil-orumurayenum',
  dbId: '02bf3f77-0b5c-4dfc-8d68-030ff076d47e',
  titleEn: 'Vaazhvinil Orumurayenum',
  titleTa: 'வாழ்வினில் ஒருமுறையேனும்',
  artistId: '24f966e7-6182-4ee9-aab8-668b64ff96c0',
  artist: 'Nandha Music',
  composer: 'Siddha Guruji',
  lyricist: '',
  albumId: 'fbb9ed80-6e06-409d-a9a5-f0ced14a1c63',
  album: 'அண்ணாமலையார்',
  genre: 'Devotional',
  language: 'Tamil',
  durationSec: 224,
  audio128: 'audio/vaazhvinil-orumurayenum.mp3',
  audio320: 'audio/vaazhvinil-orumurayenum.mp3',
  cover: 'https://example.test/vaazhvinil-cover.webp',
  status: 'published',
  plays: 0,
  releaseDate: '2026-12-10',
  hookStartSec: 0,
  hookDurationSec: 30,
  description: '',
  storyTa: '',
  storyEn: '',
  scheduledAt: null,
  lyricsTa: DB_LYRICS_TA,
  lyricsEn: [],
}

describe('TrackEditor', () => {
  it('renders the new-track editor without crashing', async () => {
    mockTrackState.track = null
    mockTrackState.loading = false
    const { container, cleanup } = await renderEditor('/admin/tracks/new')
    try {
      expect(container.innerHTML).not.toContain('Something went wrong')
      expect(container.innerHTML).toContain('admin.editorStepBasics')
      expect(container.innerHTML).toContain('admin.titleTa')
    } finally {
      await cleanup()
    }
  })

  it('renders the edit-track editor with the track loaded', async () => {
    mockTrackState.track = MALAIYORAM_TRACK
    mockTrackState.loading = false
    const { container, cleanup } = await renderEditor('/admin/tracks/malaiyoram-veesiya-kaatre/edit')
    try {
      expect(container.innerHTML).not.toContain('Something went wrong')
      expect(container.innerHTML).toContain('admin.editorStepBasics')
      // The init effect fills the form from the loaded track.
      const titleInput = container.querySelector('input')
      expect(titleInput?.value).toBe('மலையோரம் வீசிய காற்றே')
    } finally {
      await cleanup()
    }
  })

  it('shows the DB lyrics (40 Tamil lines) on reopen, never the 4 fallback lines', async () => {
    // The DB row is still in flight: the editor shows a loading
    // state — there is no form to initialise until the DB row
    // arrives (PR #18: the static fallback is gone, so nothing
    // initialises from a local entry any more).
    mockTrackState.track = null
    mockTrackState.loading = true
    const { container, act, rerender, cleanup } = await renderEditor(
      '/admin/tracks/vaazhvinil-orumurayenum/edit',
    )
    try {
      expect(container.innerHTML).not.toContain('admin.lyricsTa')

      // The real DB track arrives a moment later — the form must
      // initialise from it (same id, so an id-only guard blocks
      // this and the stale 4 fallback lines survive).
      mockTrackState.track = VAAZHVINIL_DB_TRACK
      mockTrackState.loading = false
      await rerender()

      await clickStep(container, act, 'admin.editorStepLyrics')
      const taAfter = textareaFor(container, 'admin.lyricsTa')
      const enAfter = textareaFor(container, 'admin.lyricsEn')
      const lines = taAfter.value.split('\n')
      expect(lines).toHaveLength(40)
      expect(lines[0]).toBe('வாழ்வினில் ஒருமுறையேனும்')
      expect(taAfter.value).not.toContain('அண்ணாமலையாரே அருள் தாரும்')
      expect(enAfter.value).toBe('')
    } finally {
      await cleanup()
    }
  })

  it('shows the stored audio file and duration on reopen even when the browser cannot load the raw storage path (Malaiyoram)', async () => {
    // Regression for the 28 Nov 2026 live failure: on reopen the
    // Media tab was blank and the Preview hook showed "Duration
    // unknown", although the mp3 is stored. The fixture is mapTrack's
    // ACTUAL output shape for the live row — it carries audio128 /
    // audio320 / durationSec and NO audioName — so a fix that relies
    // on audioName cannot pass here. The old code loaded the raw
    // private-bucket path into a real Audio element; in a real
    // browser that errors and clobbered the stored duration with
    // null. jsdom's Audio never errors, so the stub below fires
    // onerror the way a real browser does. This test FAILS on the
    // old code (duration becomes "Duration unknown", preview src is
    // the raw path) and passes with the fix.
    expect('audioName' in MALAIYORAM_TRACK).toBe(false)
    expect(MALAIYORAM_TRACK.durationSec).toBe(351)
    expect(MALAIYORAM_TRACK.audio128).toBe('audio/malaiyoram-veesiya-kaatre.mp3')
    mockTrackState.track = MALAIYORAM_TRACK
    mockTrackState.loading = false
    let realAudio = null
    // A real browser fails to load the raw private-bucket path
    // (audio/<slug>.mp3 is not a URL) — fire onerror like one.
    const FailingAudio = class {
      set src(_value) {
        setTimeout(() => {
          if (typeof this.onerror === 'function') this.onerror()
        }, 0)
      }
      get src() {
        return ''
      }
    }
    const { container, act, cleanup } = await renderEditor(
      '/admin/tracks/malaiyoram-veesiya-kaatre/edit',
      {
        media: true,
        beforeMount: () => {
          realAudio = globalThis.Audio
          globalThis.Audio = FailingAudio
        },
      },
    )
    try {
      // Let the stubbed Audio error fire (old code clobbers the
      // duration to null here; the fix never loads the raw path).
      await act(async () => {
        await new Promise((r) => setTimeout(r, 100))
      })
      // Media tab: the stored mp3 basename is shown.
      await clickStep(container, act, 'admin.editorStepMedia')
      expect(container.textContent).toContain('malaiyoram-veesiya-kaatre.mp3')
      expect(container.textContent).toContain('admin.editorDuration')

      // Preview hook tab: stored duration, not "unknown", and the
      // audio element points at the MINTED preview URL, not the raw
      // private-bucket path.
      await clickStep(container, act, 'admin.editorStepHook')
      await act(async () => {
        await new Promise((r) => setTimeout(r, 100))
      })
      expect(container.textContent).toContain('5:51')
      expect(container.textContent).not.toContain('admin.editorUnknownDuration')
      const audioEl = container.querySelector('audio')
      expect(audioEl?.getAttribute('src')).toBe('https://example.test/preview.mp3')

      // Play Preview actually starts the hook (minted URL, not the
      // raw path that could never play).
      const playBtn = [...container.querySelectorAll('button')].find((b) =>
        b.textContent.includes('admin.editorPlayPreview'),
      )
      expect(playBtn).toBeTruthy()
      await act(async () => {
        playBtn.click()
        await new Promise((r) => setTimeout(r, 50))
      })
      expect(container.textContent).toContain('admin.editorStopPreview')
    } finally {
      if (realAudio) globalThis.Audio = realAudio
      await cleanup()
    }
  })

  // P1-3 (10 Dec 2026): the editor shows ONE status line when the
  // save could not create the guest 5 s preview clip, and nothing
  // when the clip was stored (or not attempted).
  async function saveWithPreviewResult(previewClipOk) {
    mockTrackState.track = MALAIYORAM_TRACK
    mockTrackState.loading = false
    mockSave.enabled = true
    mockSave.calls = 0
    mockSave.result = {
      id: MALAIYORAM_TRACK.slug,
      dbId: MALAIYORAM_TRACK.dbId,
      titleEn: MALAIYORAM_TRACK.titleEn,
      titleTa: MALAIYORAM_TRACK.titleTa,
      lyricsOk: true,
      previewClipOk,
    }
    const view = await renderEditor('/admin/tracks/malaiyoram-veesiya-kaatre/edit')
    await view.act(async () => {
      const form = view.container.querySelector('form')
      const { Event: DomEvent } = form.ownerDocument.defaultView
      form.dispatchEvent(new DomEvent('submit', { bubbles: true, cancelable: true }))
      await new Promise((r) => setTimeout(r, 50))
    })
    return view
  }

  it('shows the guest-preview status line when the clip could not be created', async () => {
    const { container, act, cleanup } = await saveWithPreviewResult(false)
    try {
      expect(mockSave.calls).toBe(1)
      expect(container.textContent).toContain('admin.editorPreviewClipFailed')
      // Also on the Media step (where the audio lives) — once, not twice.
      await clickStep(container, act, 'admin.editorStepMedia')
      expect(container.textContent.split('admin.editorPreviewClipFailed')).toHaveLength(2)
    } finally {
      mockSave.enabled = false
      await cleanup()
    }
  })

  it('shows no preview status line when the clip was stored or not attempted', async () => {
    for (const result of [true, null]) {
      const { container, cleanup } = await saveWithPreviewResult(result)
      try {
        expect(mockSave.calls).toBe(1)
        expect(container.textContent).not.toContain('admin.editorPreviewClipFailed')
      } finally {
        mockSave.enabled = false
        await cleanup()
      }
    }
  })
})

// LyricsPanel regression tests (lyrics review, 10 Dec 2026):
// - an untimed line inside synced lyrics (blank mm:ss -> startSec
//   null) used to `break` the active-line scan, freezing the
//   highlight on the line before it for the rest of the song;
// - a non-finite clock must highlight nothing (no crash);
// - English mode left over from a previous track tagged Tamil text
//   lang="en"; the lang attribute follows the text actually shown;
// - an empty lines list shows "Lyrics coming soon", never a blank list.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { installDom } from '../../lib/__tests__/testHelpers.js'

const playerState = vi.hoisted(() => ({ currentTime: 0 }))

vi.mock('../usePlayer.js', () => ({ usePlayer: () => playerState }))
vi.mock('../../lib/i18n.js', () => ({ useI18n: () => ({ t: (k) => k }) }))

let rendered = null

async function renderPanel(track) {
  installDom('https://nandhamusic.pages.dev/')
  // jsdom has no layout engine — scrollIntoView is not implemented.
  window.HTMLElement.prototype.scrollIntoView = () => {}
  const { createElement: h, act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { default: LyricsPanel } = await import('../LyricsPanel.jsx')
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const render = async (nextTrack) => {
    await act(async () => {
      root.render(h(LyricsPanel, { track: nextTrack }))
    })
  }
  await render(track)
  rendered = {
    container,
    act,
    render,
    lines: () => [...container.querySelectorAll('.lyrics-line')],
    activeText: () => container.querySelector('.lyrics-line.is-active')?.textContent ?? null,
    cleanup: async () => {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    },
  }
  return rendered
}

afterEach(async () => {
  if (rendered) await rendered.cleanup()
  rendered = null
  playerState.currentTime = 0
})

const SYNCED_WITH_GAP = {
  id: 'song',
  syncedLyrics: [
    { t: 0, ta: 'ஒன்று', en: 'one' },
    { t: null, ta: 'இடைவேளை', en: 'interlude' },
    { t: 10, ta: 'மூன்று', en: 'three' },
    { t: 20, ta: 'நான்கு', en: 'four' },
  ],
}

describe('LyricsPanel — active synced line', () => {
  it('an untimed line does not freeze the highlight', async () => {
    playerState.currentTime = 15
    const panel = await renderPanel(SYNCED_WITH_GAP)
    expect(panel.activeText()).toBe('மூன்று')
    playerState.currentTime = 25
    await panel.render({ ...SYNCED_WITH_GAP })
    expect(panel.activeText()).toBe('நான்கு')
  })

  it('highlights nothing before the first timestamp or with a NaN clock', async () => {
    playerState.currentTime = Number.NaN
    const panel = await renderPanel(SYNCED_WITH_GAP)
    expect(panel.activeText()).toBeNull()
    expect(panel.lines()).toHaveLength(4)
  })

  it('a timestamp that is not a finite number reads as untimed, never crashes', async () => {
    playerState.currentTime = 5
    const panel = await renderPanel({
      id: 'bad',
      syncedLyrics: [
        { t: 'abc', ta: 'அ' },
        { t: Number.NaN, ta: 'ஆ' },
        { t: 2, ta: 'இ' },
      ],
    })
    expect(panel.activeText()).toBe('இ')
  })
})

describe('LyricsPanel — empty and language states', () => {
  it('empty lyrics show the coming-soon message', async () => {
    const panel = await renderPanel({ id: 'none', lyricsTa: [], lyricsEn: [], syncedLyrics: [] })
    expect(panel.container.textContent).toContain('player.lyricsSoon')
    expect(panel.lines()).toHaveLength(0)
  })

  it('English mode carried to a Tamil-only track shows Tamil tagged lang="ta"', async () => {
    const panel = await renderPanel({ id: 'both', lyricsTa: ['தமிழ் வரி'], lyricsEn: ['english line'] })
    const englishButton = [...panel.container.querySelectorAll('button')].find(
      (b) => b.textContent === 'player.english',
    )
    await panel.act(async () => {
      englishButton.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    })
    expect(panel.lines()[0].textContent).toBe('english line')
    expect(panel.lines()[0].getAttribute('lang')).toBe('en')

    await panel.render({ id: 'ta-only', lyricsTa: ['தமிழ் மட்டும்'], lyricsEn: [] })
    expect(panel.lines()[0].textContent).toBe('தமிழ் மட்டும்')
    expect(panel.lines()[0].getAttribute('lang')).toBe('ta')
    // No English on this track: no toggle.
    expect(panel.container.querySelector('.lyrics-lang-toggle')).toBeNull()
  })

  it('English-only lyrics are tagged lang="en" and get no no-op toggle', async () => {
    const panel = await renderPanel({ id: 'en-only', lyricsTa: [], lyricsEn: ['only english'] })
    expect(panel.lines()[0].textContent).toBe('only english')
    expect(panel.lines()[0].getAttribute('lang')).toBe('en')
    expect(panel.container.querySelector('.lyrics-lang-toggle')).toBeNull()
  })
})

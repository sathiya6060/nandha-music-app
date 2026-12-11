import { useEffect, useMemo, useRef, useState } from 'react'
import { usePlayer } from './usePlayer.js'
import { useI18n } from '../lib/i18n.js'
import './player.css'

/**
 * LyricsPanel — synced or plain lyrics for a track.
 * Props: { track, className?: string }
 * track.lyricsTa may be:
 *   - an array of { t, ta, en } (synced lines, t = seconds), or
 *   - an array of plain Tamil strings, or
 *   - a plain string (lines separated by \n)
 * track.lyricsEn is the English fallback in the same shapes.
 *
 * Plain-string lyrics (e.g. the real track's lyricsTa array of strings)
 * render as a plain list: no active line, no auto-scroll — that only
 * applies when lines carry timestamps (synced).
 */
function normaliseLines(track) {
  // Synced lyrics from Supabase (B1): track.syncedLyrics is
  // [{ t, ta, en }] straight from the lyrics table.
  if (Array.isArray(track?.syncedLyrics) && track.syncedLyrics.length > 0) {
    const lines = track.syncedLyrics
      .map((l) => ({
        t: Number.isFinite(l?.t) ? l.t : null,
        ta: l?.ta || '',
        en: l?.en || null,
      }))
      .filter((l) => l.ta || l.en)
    if (lines.length > 0) {
      return { synced: lines.some((l) => l.t != null), lines }
    }
  }
  const ta = track?.lyricsTa
  const en = track?.lyricsEn
  const out = { synced: false, lines: [] }

  const toLines = (value) => {
    if (!value) return []
    if (typeof value === 'string') {
      return value
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((text) => ({ t: null, ta: text, en: null }))
    }
    if (Array.isArray(value)) {
      return value
        .map((item) => {
          if (typeof item === 'string') return { t: null, ta: item, en: null }
          if (item && typeof item === 'object') {
            return {
              t: Number.isFinite(item.t) ? item.t : null,
              ta: item.ta || item.text || item.tamil || '',
              en: item.en || item.english || null,
            }
          }
          return null
        })
        .filter((l) => l && (l.ta || l.en))
    }
    return []
  }

  const taLines = toLines(ta)
  const enLines = toLines(en)

  if (taLines.length > 0 && taLines.some((l) => l.t != null)) {
    // Synced Tamil lines; pair English by index where available.
    out.synced = true
    out.lines = taLines.map((l, i) => ({
      ...l,
      en: l.en || enLines[i]?.ta || enLines[i]?.en || null,
    }))
    return out
  }
  if (taLines.length > 0) {
    out.lines = taLines.map((l, i) => ({
      ...l,
      en: l.en || enLines[i]?.ta || null,
    }))
    return out
  }
  if (enLines.length > 0) {
    out.lines = enLines.map((l) => ({ t: l.t, ta: '', en: l.ta || l.en }))
    return out
  }
  return out
}

/**
 * Index of the line being sung at `currentTime` (-1 = none yet).
 * 10 Dec 2026 (lyrics review): the loop used to `break` on the first
 * line without a timestamp, so one untimed line (a blank mm:ss in the
 * editor saves startSec null) froze the highlight there for the rest
 * of the song. Untimed lines are skipped; the scan stops at the first
 * timed line still in the future. A non-finite clock highlights
 * nothing.
 */
function activeLineIndex(synced, lines, currentTime) {
  if (!synced || !Array.isArray(lines) || !Number.isFinite(currentTime)) return -1
  let idx = -1
  for (let i = 0; i < lines.length; i += 1) {
    const at = lines[i]?.t
    if (at == null) continue
    if (at > currentTime) break
    idx = i
  }
  return idx
}

export default function LyricsPanel({ track, className }) {
  const { currentTime } = usePlayer()
  const { t } = useI18n()
  const [lang, setLang] = useState('ta') // 'ta' | 'en'
  const activeRef = useRef(null)
  const listRef = useRef(null)

  const { synced, lines } = useMemo(() => normaliseLines(track), [track])

  const activeIndex = useMemo(() => activeLineIndex(synced, lines, currentTime), [synced, lines, currentTime])

  // Keep the active line visible (only scrolls the lyrics list itself).
  // Plain (unsynced) lyrics have no active line, so nothing scrolls.
  useEffect(() => {
    if (activeIndex >= 0 && activeRef.current) {
      activeRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }
  }, [activeIndex])

  const rootClassName = `lyrics-panel${className ? ` ${className}` : ''}`

  if (!track) {
    return (
      <div className={rootClassName}>
        <p className="lyrics-empty">{t('player.lyricsSoon')}</p>
      </div>
    )
  }

  if (lines.length === 0) {
    return (
      <div className={rootClassName}>
        <div className="lyrics-head">
          <h3>{t('common.lyrics')}</h3>
        </div>
        <p className="lyrics-empty">{t('player.lyricsSoon')}</p>
      </div>
    )
  }

  // L9: the English toggle used to be a silent no-op when a track has
  // no English lines (it just re-showed the Tamil text). Hide it
  // unless the track really has both versions (an English-only track
  // has nothing to toggle to either).
  const hasEnglish = lines.some((line) => line.en)
  const hasBoth = hasEnglish && lines.some((line) => line.ta)
  // 10 Dec 2026: `lang` survives a track change, so after picking
  // English on one track the next (Tamil-only) track rendered Tamil
  // text tagged lang="en". English mode only applies when there is
  // English to show.
  const showEnglish = lang === 'en' && hasEnglish

  return (
    <div className={rootClassName}>
      <div className="lyrics-head">
        <h3>{t('common.lyrics')}</h3>
        {hasBoth && (
          <div className="lyrics-lang-toggle" role="group" aria-label={t('common.lyrics')}>
            <button
              type="button"
              className={lang === 'ta' ? 'is-active' : ''}
              onClick={() => setLang('ta')}
              aria-pressed={lang === 'ta'}
            >
              {t('player.tamil')}
            </button>
            <button
              type="button"
              className={lang === 'en' ? 'is-active' : ''}
              onClick={() => setLang('en')}
              aria-pressed={lang === 'en'}
            >
              {t('player.english')}
            </button>
          </div>
        )}
      </div>

      <div className="lyrics-list" ref={listRef}>
        {lines.map((line, i) => {
          const text = showEnglish ? line.en || line.ta : line.ta || line.en
          // The lang attribute follows the text actually shown (a line
          // missing in the chosen language falls back to the other).
          const lineLang = line.en && text === line.en && text !== line.ta ? 'en' : 'ta'
          const isActive = synced && i === activeIndex
          return (
            <p
              key={`${line.t ?? i}-${i}`}
              ref={isActive ? activeRef : null}
              className={`lyrics-line ${isActive ? 'is-active' : ''} ${synced && i < activeIndex ? 'is-past' : ''}`}
              lang={lineLang}
            >
              {text}
            </p>
          )
        })}
      </div>
    </div>
  )
}

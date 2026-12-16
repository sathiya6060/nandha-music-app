import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../lib/i18n.js'
import { usePlayer } from '../player/usePlayer.js'
import { useToast } from '../lib/toast.jsx'
import { syncLike } from '../lib/userLibrary.js'
// Item 10 (29 Nov 2026): the liked helpers + formatDuration live in
// lib/trackUtils.js — this file only exports the TrackRow component
// (react/only-export-components).
import { formatDuration, isLiked, toggleLiked } from '../lib/trackUtils.js'
import { track as trackAnalytics, ANALYTICS_EVENTS } from '../lib/analytics.js'
import { captureEvent } from '../lib/posthog.js'
import Icon, { HeartIcon } from './Icons.jsx'
import PinButton from './PinButton.jsx'
import Spinner from './Spinner.jsx'
import AddToPlaylistPicker from './AddToPlaylistPicker.jsx'

/**
 * One track in a list.
 * Props: { track, index, queue, onPlay }
 * A11y: the cover and the title are real <button>s that play the track
 * (no clickable divs — nested buttons can't live inside one big button).
 * The heart toggles a localStorage-backed liked set ('nandha-liked').
 * Player contract: usePlayer() exposes { play, playPause, isPlaying,
 * track } (the live implementation names the current track `track`;
 * `current` is accepted as a fallback).
 */
export default function TrackRow({ track, index, queue, onPlay }) {
  const { t } = useI18n()
  const player = usePlayer()
  const showToast = useToast()
  const [liked, setLiked] = useState(() => isLiked(track.id))
  // Item 3: overflow menu (⋯) → "Add to playlist" picker.
  const [menuOpen, setMenuOpen] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const menuRef = useRef(null)

  useEffect(() => {
    if (!menuOpen) return undefined
    function handlePointerDown(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false)
    }
    function handleKeyDown(e) {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [menuOpen])

  useEffect(() => {
    function sync(e) {
      if (!e.detail || e.detail.trackId === track.id) setLiked(isLiked(track.id))
    }
    window.addEventListener('nandha-liked-changed', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('nandha-liked-changed', sync)
      window.removeEventListener('storage', sync)
    }
  }, [track.id])

  const current = player?.track ?? player?.current
  const rawPlaying = player?.isPlaying
  const isCurrent = !!current && current.id === track.id
  const isThisPlaying = isCurrent && (typeof rawPlaying === 'function' ? !!rawPlaying() : !!rawPlaying)
  // 28 Nov 2026: while this row's track is minting its signed URL
  // the cover shows a spinner + disables, so the tap reads as
  // instant instead of dead.
  const isThisLoading = isCurrent && Boolean(player?.isLoading)
  const isThisBuffering = isCurrent && Boolean(player?.isBuffering)

  function handlePlay() {
    // H9: the row's play button used to restart the current track —
    // when this IS the current track it toggles pause instead.
    if (isCurrent) { // v1.2.28: toggle even with onPlay, preserving queue
      player?.playPause?.()
      return
    }
    if (onPlay) onPlay(track)
    player?.play?.(track, queue && queue.length ? queue : [track])
  }

  // Item 9: like feedback is a toast (the heart itself is the state);
  // the write-through syncs the like to Supabase for signed-in users.
  function handleLike() {
    const nowLiked = toggleLiked(track.id)
    setLiked(nowLiked)
    // Item #5: like event on like only (track id, no user data).
    if (nowLiked) {
      trackAnalytics(ANALYTICS_EVENTS.LIKE, { trackId: track.id })
      captureEvent(ANALYTICS_EVENTS.LIKE, { trackId: track.id })
    }
    showToast?.(nowLiked ? t('toast.likedAdded') : t('toast.likedRemoved'))
    syncLike(track.id, nowLiked).catch(() => {})
  }

  // Add to queue (PT-015): the user queue plays before the context
  // continues. Feedback via the player notice (role="status").
  function handleAddToQueue() {
    player?.addToQueue?.(track)
    player?.setNotice?.(t('player.addedToQueue'))
  }

  const title = track.titleTa || track.titleEn || 'Untitled'
  const subtitle = track.titleTa && track.titleEn ? track.titleEn : track.artist

  return (
    <article
      className={`track-row${isCurrent ? ' is-current' : ''}`}
      aria-label={`${title} — ${track.artist || 'Nandha Music'}`}
    >
      <span className="track-row__index" aria-hidden="true">
        {typeof index === 'number' ? index + 1 : ''}
      </span>
      <button
        type="button"
        className="track-row__cover-btn"
        onClick={handlePlay}
        disabled={isThisLoading}
        aria-busy={isThisLoading || undefined}
        aria-pressed={isThisPlaying}
        aria-label={isThisLoading ? t('common.loading') : `${t('common.play')}: ${title}`}
      >
        {track.cover ? (
          <img className="track-row__cover" src={track.coverSmall || track.cover} onError={(e) => { if (track.cover && e.currentTarget.src !== track.cover) e.currentTarget.src = track.cover }} alt={`${track.titleEn || track.titleTa || 'Song'} cover`} decoding="async" loading="lazy" width={800} height={800} />
        ) : (
          <span className="cover-placeholder track-row__cover" aria-hidden="true">N</span>
        )}
        {(isThisLoading || isThisBuffering) && (
          <span className="track-row__loading" aria-hidden="true">
            <Spinner size={20} />
          </span>
        )}
      </button>
      <div className="track-row__info">
        {/* M20: the title is a real /track/ link (the cover + play
            buttons still play); before this no track link existed
            anywhere in-app. */}
        <Link className="track-row__title-btn" to={`/track/${track.id}`}>
          {title}
        </Link>
        <p className="track-row__sub">{subtitle}</p>
      </div>
      <span className="track-row__album">{track.album || ''}</span>
      <div className="track-row__meta">
        <span className="track-row__duration">{formatDuration(track.durationSec)}</span>
        <button
          type="button"
          className={`track-row__like${liked ? ' is-liked' : ''}`}
          onClick={handleLike}
          aria-label={liked ? `${t('common.liked')}: ${title}` : `${t('common.like')}: ${title}`}
          aria-pressed={liked}
        >
          <HeartIcon size={20} filled={liked} />
        </button>
        <button
          type="button"
          className="track-row__queue"
          onClick={handleAddToQueue}
          aria-label={`${t('common.addToQueue')}: ${title}`}
          title={t('common.addToQueue')}
        >
          <Icon name="queueAdd" size={20} />
        </button>
        {/* Item 19: download-for-offline pin (signed-in only — the
            button itself gates guests with a sign-in notice). */}
        <PinButton track={track} variant="icon" />
        <span className="atp-menu-wrap" ref={menuRef}>
          <button
            type="button"
            className="track-row__queue"
            onClick={() => setMenuOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`${t('common.more')}: ${title}`}
            title={t('common.more')}
          >
            <Icon name="more" size={20} />
          </button>
          {menuOpen && (
            <div className="atp-menu" role="menu">
              {/* Mobile UI fix (30 Nov 2026, D3): the inline like /
                  queue-add / pin / play buttons hide at ≤639px (the meta
                  column crushed the title to ~16px), so the same
                  actions live here — each closes the menu on click.
                  Add to playlist stays last. */}
              <button
                type="button"
                className="atp-menu-item"
                role="menuitem"
                onClick={() => { setMenuOpen(false); handlePlay() }}
              >
                {isThisPlaying ? t('common.pause') : t('common.play')}
              </button>
              <button
                type="button"
                className="atp-menu-item"
                role="menuitem"
                onClick={() => { setMenuOpen(false); handleLike() }}
              >
                {liked ? t('common.liked') : t('common.like')}
              </button>
              <button
                type="button"
                className="atp-menu-item"
                role="menuitem"
                onClick={() => { setMenuOpen(false); handleAddToQueue() }}
              >
                {t('common.addToQueue')}
              </button>
              <PinButton track={track} variant="row" />
              <button
                type="button"
                className="atp-menu-item"
                role="menuitem"
                onClick={() => { setMenuOpen(false); setPickerOpen(true) }}
              >
                {t('playlists.addToPlaylist')}
              </button>
            </div>
          )}
        </span>
        <button
          type="button"
          className="track-row__play"
          onClick={handlePlay}
          disabled={isThisLoading}
          aria-pressed={isThisPlaying}
          aria-label={
            isThisLoading
              ? t('common.loading')
              : isThisPlaying
                ? `${t('common.pause')}: ${title}`
                : `${t('common.play')}: ${title}`
          }
        >
          {isThisLoading ? (
            <Spinner size={18} />
          ) : (
            <Icon name={isThisPlaying ? 'pause' : 'play'} size={18} />
          )}
        </button>
      </div>
      {pickerOpen && (
        <AddToPlaylistPicker track={track} open={pickerOpen} onClose={() => setPickerOpen(false)} />
      )}
    </article>
  )
}

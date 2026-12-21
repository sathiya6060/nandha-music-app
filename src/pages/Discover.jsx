import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '../lib/i18n.js'
import { useTracks } from '../lib/supabaseCatalog.js'
import { usePlayer } from '../player/usePlayer.js'
import { setPageMeta, resetPageMeta } from '../lib/pageMeta.js'
import { isLiked, toggleLiked } from '../lib/trackUtils.js'
import Icon, { HeartIcon } from '../components/Icons.jsx'
import Spinner from '../components/Spinner.jsx'

/**
 * Discover swipe feed — vertical full-screen hook cards.
 * Each card plays a 15–30s HOOK clip: play() then seekTo(hookStartSec),
 * stop after hookDurationSec. Guests start at 0 (M4) — a hook past the
 * 5s preview limit would pause immediately and the guest would hear
 * nothing; signed-in users hear the hook as before.
 * Swipe up (touch), mouse wheel, Arrow keys, or the on-screen buttons
 * move to the next song. Not in the bottom nav — opened from the
 * Discover tab on Home and the /discover route.
 */

function isPlayable(track) {
  return !!track && !!(track.audio128 || track.audio320)
}

function DiscoverCard({ track, index, isActive, onPrev, onNext, isFirst, isLast, ref }) {
  const { t } = useI18n()
  const player = usePlayer()
  const [liked, setLiked] = useState(() => isLiked(track.id))

  useEffect(() => {
    function sync(e) {
      if (!e.detail || e.detail.trackId === track.id) setLiked(isLiked(track.id))
    }
    window.addEventListener('nandha-liked-changed', sync)
    return () => window.removeEventListener('nandha-liked-changed', sync)
  }, [track.id])

  const current = player?.track ?? player?.current
  const isCurrent = !!current && current.id === track.id
  const isPlaying = isCurrent && !!player?.isPlaying
  // 28 Nov 2026: while this card's track is minting its signed URL
  // the action shows a spinner + disables, so the tap reads as
  // instant instead of dead.
  const isThisLoading = isCurrent && Boolean(player?.isLoading)
  const title = track.titleTa || track.titleEn || 'Untitled'
  // First lyric line only. Never fall back to the title here — the
  // title-as-lyric fallback printed the same title twice on every
  // card (big lyric line + heading).
  const lyric = (track.lyricsTa && track.lyricsTa[0]) || ''
  const playable = isPlayable(track)

  const shareText = `${title} — ${track.artist || 'Nandha Music'} | Nandha Music ${window.location.origin}/discover`
  const waUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`

  function handlePlayPause() {
    if (!playable) return
    if (isCurrent) player?.playPause?.()
    else player?.play?.(track, [track])
  }

  return (
    <article ref={ref} className={`discover-card${isActive ? ' is-active' : ''}`} aria-label={`${title} — ${track.artist || 'Nandha Music'}`}>
      {track.cover ? (
        <img className="discover-card__cover" src={track.coverSmall || track.cover} onError={(e) => { if (track.cover && e.currentTarget.src !== track.cover) e.currentTarget.src = track.cover }} alt={`${title} cover`} loading={index === 0 ? 'eager' : 'lazy'} width={800} height={800} fetchPriority={index === 0 ? 'high' : undefined} />
      ) : (
        <span className="cover-placeholder discover-card__cover" aria-hidden="true" style={{ fontSize: '8rem', borderRadius: 0 }}>N</span>
      )}
      <div className="discover-card__scrim" aria-hidden="true" />
      {isFirst && <p className="discover-card__hint">{t('discover.swipeHint')}</p>}
      <div className="discover-card__nav">
        <button type="button" onClick={onPrev} disabled={isFirst} aria-label={t('discover.previous')}>
          <Icon name="chevronUp" size={22} />
        </button>
        <button type="button" onClick={onNext} disabled={isLast} aria-label={t('discover.next')}>
          <Icon name="chevronDown" size={22} />
        </button>
      </div>
      <div className="discover-card__body">
        {lyric && <p className="discover-card__lyric" lang="ta">{lyric}</p>}
        <h3 className="discover-card__title">{title}</h3>
        <p className="discover-card__artist">{[track.artist || 'Nandha Music', track.album].filter(Boolean).join(' · ')}</p>
      </div>
      <div className="discover-card__actions">
        <button
          type="button"
          className={`discover-card__action${liked ? ' is-liked' : ''}`}
          onClick={() => setLiked(toggleLiked(track.id))}
          aria-label={liked ? `${t('common.liked')}: ${title}` : `${t('common.like')}: ${title}`}
          aria-pressed={liked}
        >
          <HeartIcon size={24} filled={liked} />
        </button>
        <a
          className="discover-card__action"
          href={waUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={`${t('discover.shareWhatsApp')}: ${title}`}
          style={{ textDecoration: 'none' }}
        >
          <Icon name="share" size={22} />
        </a>
        <button
          type="button"
          className="discover-card__action"
          onClick={handlePlayPause}
          disabled={!playable || isThisLoading}
          aria-label={
            isThisLoading
              ? t('common.loading')
              : isPlaying
                ? `${t('common.pause')}: ${title}`
                : `${t('common.play')}: ${title}`
          }
        >
          {isThisLoading ? (
            <Spinner size={24} />
          ) : (
            <Icon name={isPlaying ? 'pause' : 'play'} size={24} />
          )}
        </button>
      </div>
    </article>
  )
}

export function DiscoverFeed({ style }) {
  const { t } = useI18n()
  const player = usePlayer()
  // Supabase read layer (B1) only — no static fallback (28 Nov 2026):
  // while the DB answers, the feed is empty and the loading state
  // below shows; when the DB fails, the error state shows.
  // Lyrics rendering here is unchanged (see DiscoverCard below).
  const { data: sbTracks, isLoading, isError, refetch } = useTracks()
  // Memoised: the autoplay effect deps on `feed` (M18) — a fresh
  // array every render would re-run it on every render.
  const feed = useMemo(
    () => (sbTracks ?? []).filter((tr) => tr.status === 'published'),
    [sbTracks],
  )
  const [index, setIndex] = useState(0)
  const containerRef = useRef(null)
  const cardRefs = useRef([])
  const programmaticScrollRef = useRef(false)
  const programmaticTimerRef = useRef(null)
  const firstRunRef = useRef(true)
  const isPlayingRef = useRef(false)
  const stopTimer = useRef(null)
  // Review #7 (10 Dec 2026): the hook timers read the LIVE player
  // through this ref (same pattern as AartiAlarmWatcher.playerRef) —
  // the `player` captured by the autoplay effect is the render before
  // play() took effect, so its track / isPlaying were always stale.
  const playerRef = useRef(player)
  // The hook waiting to be applied: { trackId, start, dur }. Applied
  // once the player reports that track loaded and playing (see the
  // readiness effect below) instead of after a fixed 400 ms, which
  // lost the seek whenever minting the signed URL took longer.
  const pendingHookRef = useRef(null)

  // Mirror isPlaying in a ref so the autoplay effect reads the live
  // value instead of the closure from the render that set the index.
  // Item 10 (29 Nov 2026): synced in an effect, not during render
  // (react/refs). This effect is declared BEFORE the autoplay effect,
  // so effects run in order and the autoplay tick always reads the
  // value from the latest committed render — never a stale one.
  useEffect(() => {
    isPlayingRef.current = !!player?.isPlaying
    playerRef.current = player
  })

  const current = feed[index]
  const title = current ? (current.titleTa || current.titleEn || '') : ''

  // Scroll the feed to a card AND make it the active (playing) one.
  // scrollTo by index * clientHeight was unreliable with scroll-snap
  // fighting it, so we scroll to the card's own offsetTop instead.
  const goTo = useCallback((next) => {
    const target = Math.max(0, Math.min(feed.length - 1, next))
    setIndex(target)
    const el = containerRef.current
    const card = cardRefs.current[target]
    if (el && card) {
      // Ignore scroll events from this programmatic move for ~700ms:
      // the smooth scroll passes intermediate cards, and handleScroll
      // would otherwise re-set the index (and the track) mid-flight.
      programmaticScrollRef.current = true
      clearTimeout(programmaticTimerRef.current)
      programmaticTimerRef.current = setTimeout(() => {
        programmaticScrollRef.current = false
      }, 700)
      // L2: honour reduced-motion — jump straight to the card instead
      // of the smooth scroll.
      const reduceMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      el.scrollTo({ top: card.offsetTop, behavior: reduceMotion ? 'auto' : 'smooth' })
    }
  }, [feed.length])

  // Play the hook clip for the active card.
  useEffect(() => {
    const track = feed[index]
    if (!track) return
    if (!isPlayable(track)) return
    const nowPlaying = player?.track ?? player?.current
    // Never restart the track that is already playing — opening
    // Discover (or scrolling back to) the current track used to reset
    // it to 0:00.
    if (nowPlaying && nowPlaying.id === track.id) {
      firstRunRef.current = false
      return
    }
    // On first mount, never hijack playback that is already in
    // progress elsewhere in the app — navigating to Discover used to
    // cut the current song and restart card 0's hook.
    if (firstRunRef.current) {
      firstRunRef.current = false
      if (isPlayingRef.current) return
    }
    clearTimeout(stopTimer.current)
    pendingHookRef.current = null
    player?.play?.(track, feed)
    // M4: guests start at 0, not at the hook — a hook past the 5s
    // preview limit would pause immediately and the guest would hear
    // nothing. Signed-in users hear the hook as before.
    const start = player?.isGuest ? 0 : (track.hookStartSec || 0)
    const dur = track.hookDurationSec || 30
    // Review #7: seek + stop timer are armed by the readiness effect
    // below once this track has actually loaded and started.
    pendingHookRef.current = { trackId: track.id, start, dur }
    return () => {
      pendingHookRef.current = null
      clearTimeout(stopTimer.current)
    }
    // M18: the autoplay MUST re-run when the feed loads — with only
    // [index] as a dep it would play the first card before the catalog
    // landed and never re-run for the real tracks. `feed` (new
    // identity when sbTracks lands) re-runs it; the now-playing /
    // first-run guards above still prevent a restart of the track
    // that is already playing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, feed])

  // Review #7 (10 Dec 2026): apply the pending hook once the player is
  // ready — the hook's track is current, its load (signed-URL mint +
  // metadata) is over and playback has started. loadTrackAt sets
  // isPlaying=false / isLoading=true synchronously with the track
  // change, so this cannot fire on the previous track's state. The
  // stop timer reads the live player through playerRef.
  const readyTrackId = (player?.track ?? player?.current)?.id
  const playerReady = !player?.isLoading && !!player?.isPlaying
  useEffect(() => {
    const pending = pendingHookRef.current
    if (!pending || !playerReady || readyTrackId !== pending.trackId) return
    pendingHookRef.current = null
    playerRef.current?.seekTo?.(pending.start)
    clearTimeout(stopTimer.current)
    stopTimer.current = setTimeout(() => {
      const p = playerRef.current
      const now = p?.track ?? p?.current
      if (now && now.id === pending.trackId && p?.isPlaying) p?.playPause?.()
    }, pending.dur * 1000)
  }, [readyTrackId, playerReady])

  // Native scrolling (touch / wheel / trackpad) drives the index through
  // scroll-snap: each card snaps to the top, and this derives the active
  // card from the scroll position. No custom wheel/touch handlers: the
  // old ones double-advanced with the native scroll and fought the snap.
  function handleScroll() {
    if (programmaticScrollRef.current) return
    const el = containerRef.current
    if (!el || el.clientHeight === 0) return
    const next = Math.round(el.scrollTop / el.clientHeight)
    if (next !== index) setIndex(Math.max(0, Math.min(feed.length - 1, next)))
  }

  function handleKeyDown(e) {
    if (e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); goTo(index + 1) }
    if (e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); goTo(index - 1) }
  }

  if (feed.length === 0) {
    // M18: while the catalog is loading, say so — the old code showed
    // "No results" on every first paint, then swapped in the feed.
    // Reserve the full .discover-feed box while loading so the footer
    // does not jump into the viewport and then back out (CLS <= 0.05).
    if (isLoading) {
      return (
        <div className="discover-feed" role="status" aria-busy="true" aria-label={t('common.loading')}>
          <div className="discover-card is-active" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Spinner size={32} />
          </div>
        </div>
      )
    }
    if (isError) {
      return (
        <p role="alert">
          {t('common.loadFailed')}{' '}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => refetch()}>
            {t('common.retry')}
          </button>
        </p>
      )
    }
    return <p role="status">{t('common.noResults')}</p>
  }

  return (
    <div>
      <p className="sr-only" aria-live="polite">{t('discover.nowShowing', { title })}</p>
      <div
        ref={containerRef}
        className="discover-feed"
        style={style}
        // S6845: tabIndex={0} on a non-interactive region is flagged —
        // tabIndex={-1} is not: the feed is no longer a Tab stop, but
        // arrow-key nav still works (click focuses it, and keydowns
        // from the card buttons inside bubble up to onKeyDown).
        tabIndex={-1}
        role="region"
        aria-label={t('discover.title')}
        onScroll={handleScroll}
        onKeyDown={handleKeyDown}
      >
        {feed.map((track, i) => (
          <DiscoverCard
            key={track.id}
            ref={(el) => { cardRefs.current[i] = el }}
            track={track}
            index={i}
            isActive={i === index}
            isFirst={i === 0}
            isLast={i === feed.length - 1}
            onPrev={() => goTo(i - 1)}
            onNext={() => goTo(i + 1)}
          />
        ))}
      </div>
    </div>
  )
}

/** Route '/discover'. */
export default function Discover() {
  const { t } = useI18n()
  const player = usePlayer()
  // P-M2: per-route title/meta (was Home's title/meta).
  useEffect(() => {
    setPageMeta({
      title: 'Discover',
      description: 'Discover Nandha Music — swipe through songs and find your next favourite.',
      url: '/discover',
    })
    return resetPageMeta
  }, [])
  return (
    <div>
      <h1 className="sr-only">{t('discover.title')}</h1>
      <p className="page-head__sub" style={{ margin: '12px 0' }}>{t(player?.isGuest ? 'discover.subtitleGuest' : 'discover.subtitle')}</p>
      <DiscoverFeed />
    </div>
  )
}

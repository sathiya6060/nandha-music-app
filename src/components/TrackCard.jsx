import { Link } from 'react-router-dom'
import { useI18n } from '../lib/i18n.js'
import { usePlayer } from '../player/usePlayer.js'
import Spinner from './Spinner.jsx'

/**
 * Track card (grid / horizontal scroll).
 * Props: { track }. The cover plays the track; the title is a real
 * /track/ link (M20 — before this, no track link existed anywhere
 * in-app, so a card could only be played, never opened).
 *
 * 28 Nov 2026: while this track's signed URL is being minted the
 * cover shows a spinner on a dark scrim and the button disables —
 * the first Play click used to look dead for ~10s with a stale Play
 * state and no feedback at all.
 */
export default function TrackCard({ track, queue }) {
  const { t } = useI18n()
  const player = usePlayer()

  const title = track.titleTa || track.titleEn || 'Untitled'
  const isCurrent = player?.track?.id === track.id
  const isThisLoading = Boolean(player?.isLoading && isCurrent)
  const isThisBuffering = Boolean(player?.isBuffering && isCurrent)

  function handlePlay() {
    // v1.2.28: tapping the current track's card toggles pause/resume
    // and preserves the queue, instead of restarting it as a
    // single-track queue.
    if (isCurrent) player?.playPause?.()
    // v1.2.30: play inside the section's list so Next/Previous work
    // (a lone [track] queue left both buttons dead after a card tap).
    else player?.play?.(track, Array.isArray(queue) && queue.length > 0 ? queue : [track])
  }

  return (
    <article className="track-card">
      <button
        type="button"
        className="track-card__play-btn"
        onClick={handlePlay}
        disabled={isThisLoading}
        aria-busy={isThisLoading || undefined}
        aria-label={
          isThisLoading
            ? t('common.loading')
            : `${t('common.play')}: ${title} — ${track.artist || 'Nandha Music'}`
        }
      >
        {track.cover ? (
          <img className="track-card__cover" src={track.coverSmall || track.cover} onError={(e) => { if (track.cover && e.currentTarget.src !== track.cover) e.currentTarget.src = track.cover }} alt={`${track.titleEn || track.titleTa || 'Song'} cover`} decoding="async" loading="lazy" width={400} height={400} />
        ) : (
          <span
            className="cover-placeholder track-card__cover"
            aria-hidden="true"
            style={{ fontSize: '3rem', aspectRatio: '1', width: '100%', height: 'auto' }}
          >
            N
          </span>
        )}
        {(isThisLoading || isThisBuffering) && (
          <span className="track-card__loading" aria-hidden="true">
            <Spinner size={40} />
          </span>
        )}
      </button>
      <h3 className="track-card__title">
        <Link to={`/track/${track.id}`}>{title}</Link>
      </h3>
      <p className="track-card__artist">{track.artist || 'Nandha Music'}</p>
    </article>
  )
}

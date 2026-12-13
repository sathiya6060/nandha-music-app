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
export default function TrackCard({ track }) {
  const { t } = useI18n()
  const player = usePlayer()

  const title = track.titleTa || track.titleEn || 'Untitled'
  const isThisLoading = Boolean(player?.isLoading && player?.track?.id === track.id)

  function handlePlay() {
    player?.play?.(track, [track])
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
          <img className="track-card__cover" src={track.cover} alt={`${track.titleEn || track.titleTa || 'Song'} cover`} decoding="async" loading="lazy" width={800} height={800} />
        ) : (
          <span
            className="cover-placeholder track-card__cover"
            aria-hidden="true"
            style={{ fontSize: '3rem', aspectRatio: '1', width: '100%', height: 'auto' }}
          >
            N
          </span>
        )}
        {isThisLoading && (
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

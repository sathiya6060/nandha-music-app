import { useEffect, useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { useI18n } from '../lib/i18n.js'
import { useTrack, useTracks, findByIdOrSlug } from '../lib/supabaseCatalog.js'
import { isReleased } from '../lib/catalog/catalogMappers.js'
import { validatePreviewToken } from '../lib/previewToken.js'
import { shareLink } from '../lib/share.js'
import { captureEvent } from '../lib/posthog.js'
import { absoluteUrl } from '../lib/pageMeta.js'
import { shareOrDownloadStoryCard } from '../lib/shareCard.js'
import TrackRow from '../components/TrackRow.jsx'
import PinButton from '../components/PinButton.jsx'
import HideButton from '../components/HideButton.jsx'
import EmptyState from '../components/EmptyState.jsx'
import { DetailLoading, DetailLoadError } from '../components/DetailStates.jsx'
import Icon from '../components/Icons.jsx'
import Spinner from '../components/Spinner.jsx'
import { usePlayer } from '../player/usePlayer.js'
import { formatTime } from '../player/playerHelpers.js'
import AddToPlaylistPicker from '../components/AddToPlaylistPicker.jsx'
import { setPageMeta, resetPageMeta, setJsonLd } from '../lib/pageMeta.js'

/**
 * Route '/track/:id' — deep link to a single song (H1, OpenCodeReview
 * 26 Nov 2026: shared links used to be dead — /track/:id had no route
 * and the catch-all sent the visitor home). Resolves the track and
 * shows it; playback starts only when the visitor presses Play (B2:
 * the old auto-open + autoplay on direct load meant the track page
 * itself was never seen). Unknown ids show the not-found state.
 */
export default function Track() {
  const { t } = useI18n()
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const player = usePlayer()
  const [shared, setShared] = useState(false)
  const [linkCopied, setLinkCopied] = useState(false)
  const [cardState, setCardState] = useState('')
  const [cardBusy, setCardBusy] = useState(false)
  // Item 3: "Add to playlist" picker for this track.
  const [pickerOpen, setPickerOpen] = useState(false)

  // Item 17: draft preview (?preview=<token>) — a signed, expiring
  // link that renders the track page without publishing it. The token
  // is validated server-side (validate_preview_token RPC); an unknown
  // or expired token falls through to the normal flow, which shows
  // the expired state below instead of the track.
  const previewToken = searchParams.get('preview')
  // The token the loaded preview belongs to — when the URL token
  // changes, the derived values below read as "not checked yet"
  // until the new validation resolves (no setState-in-effect).
  const [previewState, setPreviewState] = useState({
    token: previewToken,
    track: null,
    checked: !previewToken,
  })
  useEffect(() => {
    if (!previewToken) return undefined
    let cancelled = false
    void validatePreviewToken(previewToken).then((track) => {
      if (cancelled) return
      setPreviewState({ token: previewToken, track, checked: true })
    })
    return () => {
      cancelled = true
    }
  }, [previewToken])
  const previewTrack = previewState.token === previewToken ? previewState.track : null
  const previewChecked = previewState.token === previewToken ? previewState.checked : false

  // Supabase read layer first (B1) — no static fallback (28 Nov 2026):
  // while the DB answers, nothing has resolved yet and the loading
  // state below shows; when the DB fetch actually failed
  // (unreachable / error) the error state below shows — but NOT when
  // the DB was reached and the track is simply absent (deleted). In
  // that case the page must show Not Found (28 Nov 2026: a deleted
  // Vaazhvinil used to render its full page from the static catalog).
  // M17: resolve from the already-loaded list first — on client-side
  // nav from Home the list is in hand, so the page renders at once
  // instead of flashing "No results found" while the single fetch
  // is still in flight (live repro 28 Nov 2026: 1 s flash in the
  // harness, longer in the cloud browser). The single fetch covers
  // direct loads.
  const { data: sbTrack, isLoading: trackLoading, isError: trackError, refetch: refetchTrack } = useTrack(id)
  const { data: sbTracks, isLoading: tracksLoading } = useTracks()
  const track =
    // FIX (P2-21): a direct /track/<slug> for a published track with a
    // future release date must not open as released (playable).
    previewTrack ?? findByIdOrSlug(sbTracks, id) ?? (sbTrack && isReleased(sbTrack) ? sbTrack : null)
  // L20: the "more from this album" list reads this too — the
  // Supabase-only list left it empty while the catalog was loading.
  const allTracks = sbTracks ?? []

  // Per-route title + OG tags (S7): "<song> — <artist> | Nandha Music",
  // absolute og:url + the track cover. Cleanup restores site defaults.
  useEffect(() => {
    if (!track) return undefined
    const name = track.titleEn || track.titleTa || ''
    setPageMeta({
      title: name,
      description: `Listen to ${name} by ${track.artist || 'Nandha Music'} — Tamil song on Nandha Music.`,
      // M1: OG/social gets the original full-size cover, not the
      // 800px card variant.
      image: track.coverOg || track.cover,
      url: `/track/${track.id}`,
      type: 'music.song',
    })
    // P-M4: structured data for the song (removed by resetPageMeta
    // on cleanup, so it never leaks onto the next route).
    setJsonLd({
      '@context': 'https://schema.org',
      '@type': 'MusicRecording',
      name,
      byArtist: { '@type': 'MusicGroup', name: track.artist || 'Nandha Music' },
      url: absoluteUrl(`/track/${track.id}`),
      ...(track.durationSec > 0 ? { duration: `PT${Math.round(track.durationSec)}S` } : {}),
    })
    return resetPageMeta
  }, [track])

  // B2: no auto-open, no autoplay on direct load — the visitor sees
  // the track page first and presses Play. (The old effect played the
  // track and opened the full player here, so the page was never seen.)

  // M17: while either query is still in flight and nothing has
  // resolved yet, show a loading state — never the not-found state.
  // Item 17: a preview token still being validated is loading too.
  if (((trackLoading || tracksLoading) && !track) || (previewToken && !previewChecked)) {
    return <DetailLoading />
  }

  // The single fetch failed (a query error, not a 404 — fetchTrack
  // throws on one): offer a retry instead of a dead-end "No results".
  if (trackError && !track) {
    return <DetailLoadError onRetry={() => refetchTrack()} />
  }

  if (!track) {
    // Item 17: a preview link whose token is unknown or expired —
    // the draft itself must stay hidden, so this is an expired-link
    // state, not the track.
    if (previewToken && previewChecked) {
      return (
        <div>
          <div className="page-head">
            <h1 className="page-head__title">{t('track.previewExpiredTitle')}</h1>
          </div>
          <EmptyState
            title={t('track.previewExpiredTitle')}
            message={t('track.previewExpires')}
            action={<Link className="btn btn-primary" to="/">{t('nav.home')}</Link>}
          />
        </div>
      )
    }
    return (
      <div>
        <div className="page-head">
          <h1 className="page-head__title">{t('track.notFound')}</h1>
        </div>
        <EmptyState
          title={t('track.notFound')}
          message={t('track.notFoundMessage')}
          action={<Link className="btn btn-primary" to="/">{t('nav.home')}</Link>}
        />
      </div>
    )
  }

  // Item 17: 404-safe slugs — a renamed track's old slug resolves
  // through slug_redirects in fetchTrack, then this canonicalises
  // the URL to the current slug (and a uuid id to its slug). The
  // preview link keeps its ?preview= token, so it never redirects.
  if (!previewToken && track.slug && track.slug !== id) {
    return <Navigate to={`/track/${track.slug}`} replace />
  }

  // Review #8 (10 Dec 2026): "more from this album" needs a real
  // albumId — for an album-less track String(undefined) ===
  // String(undefined) (and undefined === undefined) matched every
  // other album-less single. No albumId -> no album list.
  const hasAlbumId = track.albumId !== undefined && track.albumId !== null && track.albumId !== ''
  const albumTracks = hasAlbumId
    ? allTracks.filter(
        (tr) =>
          String(tr.albumId) === String(track.albumId) ||
          (Boolean(track.album) && tr.album === track.album),
      )
    : []

  function playTrack() {
    // M15: never play with an empty queue or a stale fallback object —
    // re-resolve against the loaded tracks (Supabase first) so the
    // queue and the played object carry lyrics + the fresh row.
    const fresh = allTracks.find((tr) => tr.id === track.id) || track
    const queue = allTracks.length > 0 ? allTracks : [fresh]
    player?.play?.(fresh, queue)
    player?.openPlayer?.()
  }

  async function shareCard() {
    setCardBusy(true)
    setCardState(t('share.generating'))
    try {
      const result = await shareOrDownloadStoryCard(track)
      setCardState(result === 'shared' ? t('share.shared') : t('share.downloaded'))
    } catch {
      setCardState(t('share.failed'))
    } finally {
      setCardBusy(false)
    }
  }

  async function share() {
    // FIX (share token leak): window.location.href carries the private
    // ?preview=<token> on draft preview links, so sharing leaked the
    // credential. Always share the canonical public URL.
    const url = absoluteUrl(`/track/${track.id}`)
    const shareData = {
      title: track.titleEn || track.titleTa,
      text: `${track.titleTa || track.titleEn} — ${track.artist} | Nandha Music`,
      url,
    }
    try {
      if (navigator.share) {
        await navigator.share(shareData)
        captureEvent('track_shared', { trackId: track.id, method: 'native_share' })
        return
      }
      throw new Error('no-share')
    } catch (err) {
      if (err && err.name === 'AbortError') return
      try {
        await navigator.clipboard.writeText(url)
        captureEvent('track_shared', { trackId: track.id, method: 'copy_link' })
        setShared(true)
        player?.setNotice?.(t('player.linkCopied'))
        setTimeout(() => setShared(false), 2000)
      } catch {
        player?.setNotice?.(t('player.shareFailed'))
      }
    }
  }

  // Item 17: copy-link — the canonical deep link for this track
  // (shareLink falls back to the clipboard when Web Share is
  // absent, and reports 'shared' / 'copied' / 'cancelled').
  async function copyLink() {
    const url = absoluteUrl(`/track/${track.id}`)
    const result = await shareLink({
      title: track.titleEn || track.titleTa,
      text: `${track.titleTa || track.titleEn} — ${track.artist} | Nandha Music`,
      url,
    })
    if (result === 'copied' || result === 'shared') {
      captureEvent('track_shared', { trackId: track.id, method: result === 'shared' ? 'native_share' : 'copy_link' })
      setLinkCopied(true)
      player?.setNotice?.(t('player.linkCopied'))
      setTimeout(() => setLinkCopied(false), 2000)
    } else if (result === 'failed') {
      player?.setNotice?.(t('player.shareFailed'))
    }
  }

  return (
    <div>
      {track.isPreview && (
        <p
          role="status"
          style={{
            margin: '0 0 16px',
            padding: '12px 16px',
            borderRadius: 12,
            background: '#FEF3C7',
            color: '#1E293B',
            border: '1px solid #F59E0B',
            fontSize: '0.875rem',
          }}
        >
          {t('track.previewBanner')}
          {track.previewExpiresAt ? ` ${t('track.previewExpiresOn', { date: new Date(track.previewExpiresAt).toLocaleDateString() })}` : ''}
        </p>
      )}
      <div className="detail-head">
        {track.cover ? (
          <img className="detail-head__cover" src={track.cover} alt={`Cover art for ${track.titleEn || track.titleTa}`} width={800} height={800} fetchPriority="high" />
        ) : (
          <span className="cover-placeholder cover-placeholder--lg detail-head__cover" aria-hidden="true" style={{ fontSize: '4rem' }}>N</span>
        )}
        <div style={{ minWidth: 0 }}>
          <p className="badge" style={{ marginBottom: 8 }}>{t('common.song')}</p>
          <h1 className="detail-head__title">{track.titleTa || track.titleEn}</h1>
          {track.titleEn && track.titleTa && (
            <p className="detail-head__meta">{track.titleEn}</p>
          )}
          <p className="detail-head__meta">
            {track.artistId ? <Link className="tap-area" to={`/artist/${track.artistId}`}>{track.artist}</Link> : (track.artist || 'Nandha Music')}
            {track.albumId ? <> · <Link className="tap-area" to={`/album/${track.albumId}`}>{track.album}</Link></> : ''}
            {track.genre ? ` · ${track.genre}` : ''}
            {track.durationSec ? ` · ${formatTime(track.durationSec)}` : ''}
          </p>
          <div className="detail-head__actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={playTrack}
              disabled={Boolean(player?.isLoading) || Boolean(track.isPreview)}
              aria-busy={player?.isLoading || undefined}
              title={track.isPreview ? t('track.previewNoPlay') : undefined}
            >
              {player?.isLoading ? (
                <>
                  <Spinner size={16} /> {t('common.loading')}
                </>
              ) : (
                t('common.play')
              )}
            </button>
            <button type="button" className="btn" onClick={share}>
              {shared ? t('player.copied') : t('common.share')}
            </button>
            <button type="button" className="btn" onClick={copyLink}>
              {linkCopied ? t('player.copied') : t('track.copyLink')}
            </button>
            {/* Share-as-status card (PT-025): the 1080x1920 brand card,
                Web Share with download fallback. */}
            <button type="button" className="btn btn-ghost" onClick={shareCard} disabled={cardBusy}>
              <Icon name="share" size={16} /> {t('share.statusCard')}
            </button>
            <PinButton track={track} />
            <HideButton track={track} />
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                player?.addToQueue?.(track)
                player?.setNotice?.(t('player.addedToQueue'))
              }}
            >
              <Icon name="queueAdd" size={16} /> {t('common.addToQueue')}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setPickerOpen(true)}
            >
              <Icon name="more" size={16} /> {t('playlists.addToPlaylist')}
            </button>
          </div>
          {cardState && <p role="status" style={{ margin: '8px 0 0', color: 'var(--muted)', fontSize: '0.875rem' }}>{cardState}</p>}
        </div>
      </div>

      {albumTracks.length > 1 && (
        <div className="list-stack">
          {albumTracks.map((tr, i) => (
            <TrackRow key={tr.id} track={tr} index={i} queue={albumTracks} />
          ))}
        </div>
      )}
      {pickerOpen && (
        <AddToPlaylistPicker track={track} open={pickerOpen} onClose={() => setPickerOpen(false)} />
      )}
    </div>
  )
}

import { Link, useParams } from 'react-router-dom'
import { useEffect, useMemo } from 'react'
import { useI18n } from '../lib/i18n.js'
import { setPageMeta, resetPageMeta, clipDescription } from '../lib/pageMeta.js'
import { useAlbums, useTracks, findByIdOrSlug, slugify } from '../lib/supabaseCatalog.js'
import { isReleased } from '../lib/catalog/catalogMappers.js'
import TrackRow from '../components/TrackRow.jsx'
import EmptyState from '../components/EmptyState.jsx'
import { DetailLoading, DetailLoadError } from '../components/DetailStates.jsx'
import { usePlayer } from '../player/usePlayer.js'
import { useToast } from '../lib/toast.jsx'
import { shareLink } from '../lib/share.js'

/**
 * Route '/album/:id' — album header, track list in album order, play-all.
 */
export default function Album() {
  const { t, tp } = useI18n()
  const { id } = useParams()
  const player = usePlayer()
  const showToast = useToast()
  // Supabase read layer (B1) only — no static fallback (28 Nov 2026):
  // while the DB answers, the lists are empty and the loading state
  // below shows; when the DB fails, the error state shows.
  const { data: sbAlbums, isLoading: albumsLoading, isError: albumsError, refetch: refetchAlbums } = useAlbums()
  const { data: sbTracks, isLoading: tracksLoading } = useTracks()
  const albums = sbAlbums ?? []
  const tracks = sbTracks ?? []
  // B1/H8: the route id may be a slug ('annamalaiyar') or a DB uuid —
  // the raw uuid match alone sent every slug link to "No results".
  // P2-21: a published album with a future release date rendered as
  // released with a working "Play all" (its tracks dated today/undated
  // passed the list). The page has no "coming soon" state, so an
  // unreleased album resolves like a missing one (No results).
  const found = findByIdOrSlug(albums, id)
  const album = useMemo(() => (found && isReleased(found) ? found : null), [found])

  // Per-route title + OG tags (S7). Cleanup restores site defaults.
  useEffect(() => {
    if (!album) return undefined
    const name = album.titleTa || album.title || album.titleEn || ''
    // Canonical = the slug URL the sitemap lists (never the uuid), and the
    // title carries the album once (setPageMeta appends the brand).
    const slug = slugify(album.titleEn || album.title || '')
    setPageMeta({
      title: name,
      description: clipDescription(
        `Listen to ${name}${album.artist ? ` by ${album.artist}` : ''} on Nandha Music — Tamil songs, streaming free.`,
      ),
      // M1: OG/social gets the original full-size cover.
      image: album.coverOg || album.cover,
      url: slug ? `/album/${slug}` : `/album/${album.id}`,
      type: 'music.album',
    })
    return resetPageMeta
  }, [album])

  // M17: while the lists are still loading and the album has not
  // resolved yet, show a loading state — never "No results found".
  if ((albumsLoading || tracksLoading) && !album) {
    return <DetailLoading />
  }

  if (albumsError && !album) {
    return <DetailLoadError onRetry={() => refetchAlbums()} />
  }

  if (!album) {
    return (
      <div>
        <div className="page-head">
          <h1 className="page-head__title">{t('common.noResults')}</h1>
        </div>
        <EmptyState
          title={t('common.noResults')}
          message={t('common.tryDifferent')}
          action={<Link className="btn btn-primary" to="/">{t('nav.home')}</Link>}
        />
      </div>
    )
  }

  const albumTracks = tracks
    .filter((tr) => String(tr.albumId) === String(album.id) || tr.album === (album.titleTa || album.title || album.titleEn))
    .sort((a, b) => (a.trackNo || 0) - (b.trackNo || 0))

  function playAll() {
    if (albumTracks.length > 0) player?.play?.(albumTracks[0], albumTracks)
  }

  // Item 9: Share (Web Share API + copy-link fallback) with toast
  // feedback for the copy path.
  async function handleShare() {
    const name = album.titleTa || album.title || album.titleEn || 'Nandha Music'
    const url = typeof window !== 'undefined'
      ? `${window.location.origin}/album/${album.slug || album.id}`
      : `/album/${album.slug || album.id}`
    const result = await shareLink({
      title: name,
      text: `${name} — ${album.artist || 'Nandha Music'} | Nandha Music`,
      url,
    })
    if (result === 'copied') showToast?.(t('player.linkCopied'))
    else if (result === 'failed') showToast?.(t('player.shareFailed'))
    else if (result === 'shared') showToast?.(t('share.shared'))
  }

  return (
    <div>
      <div className="detail-head">
        {album.cover ? (
          <img className="detail-head__cover" src={album.cover} alt="" width={800} height={800} fetchPriority="high" />
        ) : (
          <span className="cover-placeholder cover-placeholder--lg detail-head__cover" aria-hidden="true" style={{ fontSize: '4rem' }}>N</span>
        )}
        <div style={{ minWidth: 0 }}>
          <p className="badge" style={{ marginBottom: 8 }}>{t('common.album')}</p>
          <h1 className="detail-head__title">{album.titleTa || album.title || album.titleEn}</h1>
          <p className="detail-head__meta">
            {album.artist ? (
              // L14: never link to '#' — the artist page resolves a uuid
              // or a slugified name, and with neither there is no link.
              album.artistId || slugify(album.artist) ? (
                <Link to={`/artist/${album.artistId || slugify(album.artist)}`}>{album.artist}</Link>
              ) : (
                album.artist
              )
            ) : 'Nandha Music'}
            {album.releaseDate ? ` · ${album.releaseDate}` : ''}
            {albumTracks.length ? ` · ${tp('album.tracks', albumTracks.length)}` : ''}
          </p>
          {album.description && <p style={{ color: 'var(--muted)', margin: '8px 0 0' }}>{album.description}</p>}
          <div className="detail-head__actions">
            <button type="button" className="btn btn-primary" onClick={playAll} disabled={albumTracks.length === 0}>
              {t('common.playAll')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={handleShare}>
              {t('common.share')}
            </button>
          </div>
        </div>
      </div>

      {albumTracks.length === 0 ? (
        <EmptyState
          title={t('common.noResults')}
          message={t('home.emptyCatalog')}
          action={<Link className="btn btn-primary" to="/search">{t('search.browse')}</Link>}
        />
      ) : (
        <div className="list-stack">
          {albumTracks.map((track, i) => (
            <TrackRow key={track.id} track={track} index={i} queue={albumTracks} />
          ))}
        </div>
      )}
    </div>
  )
}

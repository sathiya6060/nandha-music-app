import { useEffect, useState } from 'react'
import { useI18n } from '../lib/i18n.js'
import { useTracks } from '../lib/supabaseCatalog.js'
import { getLikedIds } from '../lib/trackUtils.js'
import TrackRow from '../components/TrackRow.jsx'
import { Skeleton } from '../components/EmptyState.jsx'
import PageEmptyState from '../components/PageEmptyState.jsx'
import { usePlayer } from '../player/usePlayer.js'
import { setPageMeta, resetPageMeta } from '../lib/pageMeta.js'

/**
 * Route '/liked' — tracks in the localStorage liked set ('nandha-liked').
 */

// Stable empty list: `sbTracks ?? []` mints a fresh array every
// render, which re-runs the effect below and trips exhaustive-deps.
const EMPTY_LIST = []

export default function Liked() {
  const { t, tp } = useI18n()
  const player = usePlayer()
  useEffect(() => { setPageMeta({ title: t('liked.title'), url: '/liked' }); return resetPageMeta }, [t])
  // Supabase read layer (B1) only — no static fallback (28 Nov 2026).
  const { data: sbTracks, isLoading, isError, refetch } = useTracks()
  const allTracks = sbTracks ?? EMPTY_LIST
  const [likedTracks, setLikedTracks] = useState(() => {
    const ids = getLikedIds()
    return allTracks.filter((tr) => ids.has(tr.id))
  })

  useEffect(() => {
    function sync() {
      const ids = getLikedIds()
      setLikedTracks(allTracks.filter((tr) => ids.has(tr.id)))
    }
    // Review #9 (10 Dec 2026): no pruning here any more. The list
    // compared against is published-only and keyed by slug, so a
    // renamed slug or a temporarily unpublished / scheduled track
    // looked "orphan" and its like was silently deleted for good.
    // Likes the catalog cannot show are just not rendered (the filter
    // in sync()); they come back when the track is published again.
    sync()
    window.addEventListener('nandha-liked-changed', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('nandha-liked-changed', sync)
      window.removeEventListener('storage', sync)
    }
  }, [allTracks])

  function playAll() {
    if (likedTracks.length > 0) player?.play?.(likedTracks[0], likedTracks)
  }

  // #8/H11: while the catalog is still loading, show a loading state —
  // the old code flashed "No liked songs" on every direct load even
  // when likes existed (they only appeared after the catalog landed).
  if (isLoading && likedTracks.length === 0) {
    return (
      <div>
        <div className="page-head">
          <h1 className="page-head__title">{t('liked.title')}</h1>
        </div>
        <p role="status" style={{ color: 'var(--muted)' }}>{t('common.loading')}</p>
        <Skeleton height={48} />
        <div style={{ marginTop: 8 }}><Skeleton height={48} /></div>
      </div>
    )
  }

  if (isError && likedTracks.length === 0) {
    return (
      <div>
        <div className="page-head">
          <h1 className="page-head__title">{t('liked.title')}</h1>
        </div>
        <div className="error-state" role="alert">
          {t('common.loadFailed')}{' '}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => refetch()}>
            {t('common.retry')}
          </button>
        </div>
      </div>
    )
  }

  if (likedTracks.length === 0) {
    return (
      <PageEmptyState
        title={t('liked.title')}
        emptyTitle={t('liked.empty')}
        emptyMessage={t('liked.emptyHint')}
      />
    )
  }

  return (
    <div>
      <div className="page-head">
        <h1 className="page-head__title">{t('liked.title')}</h1>
        <p className="page-head__sub">{tp('playlists.tracks', likedTracks.length)}</p>
      </div>
      <div className="detail-head__actions" style={{ marginTop: 0, marginBottom: 16 }}>
        <button type="button" className="btn btn-primary" onClick={playAll}>
          {t('liked.playAll')}
        </button>
      </div>
      <div className="list-stack">
        {likedTracks.map((track, i) => (
          <TrackRow key={track.id} track={track} index={i} queue={likedTracks} />
        ))}
      </div>
    </div>
  )
}

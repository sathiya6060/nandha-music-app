import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../lib/i18n.js'
import { useArtists, useTracks } from '../lib/supabaseCatalog.js'
import { formatBytes } from '../lib/offline.js'
import { getExpiredPins, getPinnedSizes, getPinnedTracks, removeExpiredPin, unpinTrack } from '../lib/pwa.js'
import { getHiddenIds, unhideTrack } from '../lib/hiddenTracks.js'
import { getLikedIds } from '../lib/trackUtils.js'
import { usePlayer } from '../player/usePlayer.js'
import { isPlayable, canPlayOfflinePinned } from '../player/playerHelpers.js'
// Item 10 (29 Nov 2026): the user-playlist / followed-artist helpers
// live in lib/libraryData.js — this file only exports the Library
// page component (react/only-export-components).
import { getFollowedArtistIds, getUserPlaylists } from '../lib/libraryData.js'
import PageEmptyState from '../components/PageEmptyState.jsx'
import OfflineStorage from '../components/OfflineStorage.jsx'
import PinButton from '../components/PinButton.jsx'
import Icon from '../components/Icons.jsx'
import { setPageMeta, resetPageMeta } from '../lib/pageMeta.js'

/**
 * Route '/library' — localStorage-backed.
 * User playlists, liked songs count, followed artists.
 */
export default function Library() {
  const { t, tp } = useI18n()
  useEffect(() => {
    setPageMeta({ title: 'Library', description: 'Your Nandha Music library — liked songs, playlists and downloads.', url: '/library' })
    return resetPageMeta
  }, [])
  const player = usePlayer()
  // Supabase read layer (B1) only — no static fallback (28 Nov 2026).
  const { data: sbTracks, isError: tracksError, refetch: refetchTracks } = useTracks()
  const { data: sbArtists, isError: artistsError, refetch: refetchArtists } = useArtists()
  const allTracks = sbTracks ?? []
  const allArtists = sbArtists ?? []
  const catalogError = tracksError || artistsError
  const catalogErrorBanner = catalogError ? (
    <div className="error-state" role="alert" style={{ marginBottom: 16 }}>
      {t('common.loadFailed')}{' '}
      <button type="button" className="btn btn-primary btn-sm" onClick={() => { void refetchTracks(); void refetchArtists() }}>
        {t('common.retry')}
      </button>
    </div>
  ) : null
  const [userPlaylists, setUserPlaylists] = useState(() => getUserPlaylists())
  // #8/H11: the liked COUNT is the raw localStorage set size — an id
  // with no catalog track still counted. Keep the id set in state and
  // derive the count by joining the loaded catalog below.
  const [likedIds, setLikedIds] = useState(() => getLikedIds())
  const [followedIds, setFollowedIds] = useState(() => getFollowedArtistIds())
  // Spotify batch (27 Nov 2026): pinned (offline) + hidden tracks.
  const [pinned, setPinned] = useState([])
  // Item 19: expired pins (bytes deleted after 7 days) + per-track sizes.
  const [expired, setExpired] = useState([])
  const [sizes, setSizes] = useState(new Map())
  const [hiddenIds, setHiddenIds] = useState(() => getHiddenIds())

  useEffect(() => {
    let alive = true
    async function loadPinned() {
      try {
        const [list, expiredList, sizeList] = await Promise.all([
          getPinnedTracks(),
          getExpiredPins(),
          getPinnedSizes(),
        ])
        if (!alive) return
        setPinned(list)
        setExpired(expiredList)
        setSizes(new Map(sizeList.map((s) => [String(s.trackId), s.bytes])))
      } catch {
        /* pinned list is best-effort — Library works without it */
      }
    }
    function sync() {
      setUserPlaylists(getUserPlaylists())
      setLikedIds(getLikedIds())
      setFollowedIds(getFollowedArtistIds())
      setHiddenIds(getHiddenIds())
      loadPinned().catch(() => {})
    }
    loadPinned().catch(() => {})
    window.addEventListener('nandha-liked-changed', sync)
    window.addEventListener('nandha-followed-changed', sync)
    window.addEventListener('nandha-playlists-changed', sync)
    window.addEventListener('nandha-pinned-changed', sync)
    window.addEventListener('nandha-hidden-changed', sync)
    window.addEventListener('storage', sync)
    return () => {
      alive = false
      window.removeEventListener('nandha-liked-changed', sync)
      window.removeEventListener('nandha-followed-changed', sync)
      window.removeEventListener('nandha-playlists-changed', sync)
      window.removeEventListener('nandha-pinned-changed', sync)
      window.removeEventListener('nandha-hidden-changed', sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  const likedTracks = allTracks.filter((tr) => likedIds.has(tr.id)).slice(0, 3)
  // #8/H11: count only liked ids that exist in the loaded catalog —
  // orphan ids (deleted tracks) no longer inflate the count.
  const likedCount = allTracks.filter((tr) => likedIds.has(tr.id)).length
  const followedArtists = allArtists.filter((a) => followedIds.has(a.id))
  // Pinned meta carries only {trackId, title, pinnedAt} — join the
  // catalog for cover/artist; fall back to the stored title.
  // Item 19: a pin whose catalog row never loaded (offline) is a
  // synthetic object with pinnedOffline: true and no audio URL —
  // PlayerContext lets it through the play gate when offline, so
  // the pinned bytes still play (the signed-in gate inside the
  // blob lookup still applies — a guest never gets the bytes).
  const pinnedTracks = pinned
    .map((m) => allTracks.find((tr) => String(tr.id) === String(m.trackId)) || { id: m.trackId, titleEn: m.title, titleTa: m.title, artist: '', pinnedOffline: true })
  // Item 19: expired pins join the catalog the same way, so the
  // re-download button has a real track to pin.
  const expiredTracks = expired
    .map((m) => allTracks.find((tr) => String(tr.id) === String(m.trackId)) || { id: m.trackId, titleEn: m.title, titleTa: m.title, artist: '' })
  const hiddenTracks = allTracks.filter((tr) => hiddenIds.has(tr.id))
  const hasAnything = userPlaylists.length > 0 || likedCount > 0 || followedArtists.length > 0 || pinnedTracks.length > 0 || expiredTracks.length > 0 || hiddenTracks.length > 0

  if (!hasAnything) {
    if (catalogError) {
      return (
        <div>
          <div className="page-head">
            <h1 className="page-head__title">{t('library.title')}</h1>
          </div>
          {catalogErrorBanner}
        </div>
      )
    }
    return (
      <PageEmptyState
        title={t('library.title')}
        emptyTitle={t('library.empty')}
        emptyMessage={t('library.emptyHint')}
      />
    )
  }

  return (
    <div>
      <div className="page-head">
        <h1 className="page-head__title">{t('library.title')}</h1>
      </div>

      {catalogErrorBanner}

      <section className="section" aria-label={t('liked.title')}>
        <div className="section-head">
          <div>
            <h2 className="section-title">
              {t('liked.title')}{' '}
              {/* PT-007: Liked Songs is pinned at the top of Library. */}
              <span className="pinned-badge" title={t('library.pinnedBadge')}>
                <Icon name="pin" size={14} /> {t('library.pinnedBadge')}
              </span>
            </h2>
            <p className="section-subtitle">{tp('playlists.tracks', likedCount)}</p>
          </div>
          {likedCount > 0 && <Link className="section-link" to="/liked">{t('common.seeAll')} →</Link>}
        </div>
        {likedCount === 0 ? (
          <p style={{ color: 'var(--muted)' }}>{t('liked.emptyHint')}</p>
        ) : (
          <ul className="list-stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {likedTracks.map((tr) => (
              <li key={tr.id}>
                <Link to="/liked" style={{ color: 'var(--text)', textDecoration: 'none' }}>
                  <span style={{ display: 'block', padding: '8px', borderRadius: 12, background: 'var(--surface)' }}>
                    {tr.titleTa || tr.titleEn} — {tr.artist}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="section" aria-label={t('library.pinned')}>
        <div className="section-head">
          <div>
            <h2 className="section-title">{t('library.pinned')}</h2>
            <p className="section-subtitle">{tp('playlists.tracks', pinnedTracks.length)}</p>
          </div>
        </div>
        {/* Item 19: storage meter — used vs quota, downloads total,
            queued plays, remove-all. */}
        <OfflineStorage />
        {pinnedTracks.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>{t('library.pinnedEmpty')}</p>
        ) : (
          <ul className="list-stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {pinnedTracks.map((tr) => (
              <li key={tr.id} className="pinned-row">
                <button
                  type="button"
                  className="pinned-row__main"
                  onClick={() => {
                    // L18: a pinned track missing from the catalog is a
                    // synthetic object with no audio — its play button
                    // used to do nothing at all. Say so instead.
                    // Item 19: except when offline — a pinnedOffline
                    // track plays from its cached bytes (the player
                    // gate lets it through; the signed-in gate inside
                    // the blob lookup still applies).
                    if (isPlayable(tr) || canPlayOfflinePinned(tr)) player?.play?.(tr, [tr])
                    else player?.setNotice?.(t('player.unplayable'))
                  }}
                >
                  <span className="pinned-row__title">{tr.titleTa || tr.titleEn}</span>
                  {tr.artist && <span className="pinned-row__artist">{tr.artist}</span>}
                  {sizes.get(String(tr.id)) != null && (
                    <span className="pinned-row__size">{formatBytes(sizes.get(String(tr.id)))}</span>
                  )}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => unpinTrack(tr)}
                >
                  {t('player.unpin')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Item 19: expired downloads — bytes deleted after 7 days.
          Re-download is the same signed-in-gated PinButton; Remove
          drops the expired entry. */}
      {expiredTracks.length > 0 && (
        <section className="section" aria-label={t('offline.expired')}>
          <div className="section-head">
            <div>
              <h2 className="section-title">{t('offline.expired')}</h2>
              <p className="section-subtitle">{t('offline.expiredHint')}</p>
            </div>
          </div>
          <ul className="list-stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {expiredTracks.map((tr) => (
              <li key={tr.id} className="pinned-row">
                <span className="pinned-row__main">
                  <span className="pinned-row__title">{tr.titleTa || tr.titleEn}</span>
                  {tr.artist && <span className="pinned-row__artist">{tr.artist}</span>}
                </span>
                {isPlayable(tr) && (
                  <PinButton track={tr} label={t('offline.downloadAgain')} />
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => removeExpiredPin(tr.id)}
                >
                  {t('common.remove')}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {hiddenTracks.length > 0 && (
        <section className="section" aria-label={t('library.hidden')}>
          <div className="section-head">
            <div>
              <h2 className="section-title">{t('library.hidden')}</h2>
              <p className="section-subtitle">{tp('playlists.tracks', hiddenTracks.length)}</p>
            </div>
          </div>
          <ul className="list-stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {hiddenTracks.map((tr) => (
              <li key={tr.id} className="pinned-row">
                <span className="pinned-row__main">
                  <span className="pinned-row__title">{tr.titleTa || tr.titleEn}</span>
                  {tr.artist && <span className="pinned-row__artist">{tr.artist}</span>}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => unhideTrack(tr.id)}
                >
                  {t('common.unhide')}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="section" aria-label={t('playlists.title')}>
        <div className="section-head">
          <div>
            <h2 className="section-title">{t('playlists.title')}</h2>
            <p className="section-subtitle">{tp('playlists.tracks', userPlaylists.reduce((n,pl)=>n+allTracks.filter((tr)=>(pl.trackIds||[]).includes(tr.id)).length,0))}</p>
          </div>
          <Link className="section-link" to="/playlists">{t('common.seeAll')} →</Link>
        </div>
        {userPlaylists.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>{t('playlists.empty')}</p>
        ) : (
          <div className="grid-cards">
            {userPlaylists.map((p) => (
              <article className="track-card" key={p.id}>
                <Link to={`/playlist/${p.id}`} className="card-link">
                  <span className="cover-placeholder track-card__cover" aria-hidden="true" style={{ fontSize: '3rem', aspectRatio: '1', width: '100%', height: 'auto' }}>N</span>
                  <h3 className="track-card__title">{p.title}</h3>
                  <p className="track-card__artist">{tp('playlists.tracks', allTracks.filter((tr) => (p.trackIds || []).includes(tr.id)).length)}</p>
                </Link>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="section" aria-label={t('library.followedArtists')}>
        <div className="section-head">
          <div>
            <h2 className="section-title">{t('library.followedArtists')}</h2>
          </div>
        </div>
        {followedArtists.length === 0 ? (
          <p style={{ color: 'var(--muted)' }}>{t('library.followHint')}</p>
        ) : (
          <div className="chip-row">
            {followedArtists.map((a) => (
              <Link key={a.id} className="chip" to={`/artist/${a.id}`}>{a.name}</Link>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

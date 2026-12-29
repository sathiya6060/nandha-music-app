import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n, localizedTitle } from '../lib/i18n.js'
import { usePlaylists } from '../lib/supabaseCatalog.js'
import { getUserPlaylists } from '../lib/libraryData.js'
import { createPlaylist } from '../lib/userPlaylists.js'
import { useToast } from '../lib/toast.jsx'
import { track, ANALYTICS_EVENTS } from '../lib/analytics.js'
import { captureEvent } from '../lib/posthog.js'
import EmptyState from '../components/EmptyState.jsx'
import { setPageMeta, resetPageMeta } from '../lib/pageMeta.js'

/**
 * Route '/playlists' — curated playlists from the catalog plus
 * user-created playlists (localStorage). Inline form for
 * creating a playlist (no window.prompt).
 */
export default function Playlists() {
  const { t, tp, lang } = useI18n()
  useEffect(() => { setPageMeta({ title: t('playlists.title'), url: '/playlists' }); return resetPageMeta }, [t])
  const showToast = useToast()
  // Supabase read layer (B1) only — no static fallback (28 Nov 2026).
  const { data: sbPlaylists, isError: playlistsError, refetch: refetchPlaylists } = usePlaylists()
  const playlists = sbPlaylists ?? []
  const [userPlaylists, setUserPlaylists] = useState(() => getUserPlaylists())
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [showForm, setShowForm] = useState(false)

  useEffect(() => {
    function sync() { setUserPlaylists(getUserPlaylists()) }
    window.addEventListener('nandha-playlists-changed', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('nandha-playlists-changed', sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  // Item 3: creation goes through the shared CRUD helper (same
  // 80-char rule, same validation copy as the picker) — the helper
  // persists, notifies listeners and syncs for signed-in users.
  function createPlaylistHandler(e) {
    e.preventDefault()
    const result = createPlaylist(name)
    if (result.error === 'nameRequired') { setError(t('playlists.nameRequired')); return }
    if (result.error === 'nameTooLong') { setError(t('playlists.nameTooLong')); return }
    if (result.error) { setError(t('toast.playlistFailed')); return }
    setUserPlaylists(getUserPlaylists())
    setName('')
    setError('')
    setShowForm(false)
    showToast?.(t('toast.playlistCreated'))
    // Item #5: playlist created (no props — the name is user content).
    track(ANALYTICS_EVENTS.PLAYLIST_CREATE, {})
    captureEvent(ANALYTICS_EVENTS.PLAYLIST_CREATE)
  }

  function playlistCard(p) {
    const count = (p.trackIds || p.tracks || []).length
    return (
      <article className="track-card" key={p.id}>
        <Link to={`/playlist/${p.id}`} className="card-link">
          {p.cover ? (
            <img className="track-card__cover" src={p.coverSmall || p.cover} onError={(e) => { if (p.cover && e.currentTarget.src !== p.cover) e.currentTarget.src = p.cover }} alt={`${localizedTitle(p, lang)} cover`} loading="lazy" width={400} height={400} />
          ) : (
            <span className="cover-placeholder track-card__cover" aria-hidden="true" style={{ fontSize: '3rem', aspectRatio: '1', width: '100%', height: 'auto' }}>N</span>
          )}
          <h3 className="track-card__title">{localizedTitle(p, lang)}</h3>
          <p className="track-card__artist">{tp('playlists.tracks', count)}</p>
        </Link>
      </article>
    )
  }

  return (
    <div>
      <div className="page-head">
        <h1 className="page-head__title">{t('playlists.title')}</h1>
      </div>

      <div style={{ marginBottom: 8 }}>
        {!showForm ? (
          <button type="button" className="btn btn-primary" onClick={() => setShowForm(true)}>
            {t('playlists.create')}
          </button>
        ) : (
          <form className="inline-form" onSubmit={createPlaylistHandler}>
            <label className="sr-only" htmlFor="new-playlist-name">{t('playlists.namePlaceholder')}</label>
            <input
              id="new-playlist-name"
              className="input"
              type="text"
              value={name}
              onChange={(e) => { setName(e.target.value); setError('') }}
              placeholder={t('playlists.namePlaceholder')}
              maxLength={80}
            />
            <button type="submit" className="btn btn-primary">{t('common.save')}</button>
            <button type="button" className="btn btn-ghost" onClick={() => { setShowForm(false); setName(''); setError('') }}>{t('common.cancel')}</button>
            {error && <p role="alert" className="form-error">{error}</p>}
          </form>
        )}
      </div>

      {/* B4: the curated section is hidden entirely when there are no
          curated playlists — showing "No playlists yet" under
          "Curated by Nandha Music" misleads (today the live curated
          playlist has 0 songs because its DB membership is empty).
          The empty state belongs to the user's own section only. */}
      <section className="section" aria-label={t('playlists.yours')}>
        <div className="section-head">
          <div><h2 className="section-title">{t('playlists.yours')}</h2></div>
        </div>
        {userPlaylists.length === 0 ? (
          <EmptyState title={t('playlists.empty')} message={t('library.emptyHint')} />
        ) : (
          <div className="grid-cards">{userPlaylists.map(playlistCard)}</div>
        )}
      </section>

      {playlistsError && (
        <div className="error-state" role="alert" style={{ marginBottom: 16 }}>
          {t('common.loadFailed')}{' '}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => refetchPlaylists()}>
            {t('common.retry')}
          </button>
        </div>
      )}

      {playlists.length > 0 && (
        <section className="section" aria-label={t('playlists.curated')}>
          <div className="section-head">
            <div><h2 className="section-title">{t('playlists.curated')}</h2></div>
          </div>
          <div className="grid-cards">{playlists.map(playlistCard)}</div>
        </section>
      )}
    </div>
  )
}

import { useI18n } from '../lib/i18n.js'
import EmptyState, { Skeleton } from './EmptyState.jsx'

const artistLoadingStyles = {
  cover: { width: 220, height: 220, flexShrink: 0 },
  identity: { flex: 1, minWidth: 0 },
  title: { display: 'block', width: 'min(260px, 70vw)', height: 32 },
  action: { width: 92, height: 40 },
  bio: { height: 18, marginBottom: 8 },
  shortBio: { width: '68%' },
  tracks: { minHeight: 0 },
  track: { height: 64, flex: '0 0 64px' },
  albums: { minHeight: 0 },
  album: { width: 180, height: 260, flex: '0 0 180px' },
}

/**
 * Shared loading / load-failed states for the Track, Album and Artist
 * detail pages (M17). One copy instead of three near-identical blocks —
 * SonarQube flagged the triplication as new-code duplication (4.2%
 * on PR #4, over the 3% quality-gate threshold).
 */
export function DetailLoading() {
  const { t } = useI18n()
  return (
    <div style={{ minHeight: '60vh' }}>
      <div className="page-head">
        <h1 className="page-head__title">{t('common.loading')}</h1>
      </div>
      <p role="status" style={{ color: 'var(--muted)' }}>{t('common.loading')}</p>
      <Skeleton height={48} />
      <div style={{ marginTop: 8 }}><Skeleton height={48} /></div>
    </div>
  )
}

export function ArtistLoading() {
  const { t } = useI18n()
  return (
    <div className="artist-loading" aria-busy="true">
      <span className="sr-only" role="status">{t('common.loading')}</span>
      <div className="detail-head">
        <div className="detail-head__cover artist-loading__cover loading-skeleton" style={artistLoadingStyles.cover} aria-hidden="true" />
        <div className="artist-loading__identity" style={artistLoadingStyles.identity}>
          <div className="loading-skeleton" style={{ width: 96, height: 16 }} aria-hidden="true" />
          <h1 className="detail-head__title"><span className="loading-skeleton artist-loading__title" style={artistLoadingStyles.title} aria-hidden="true" /></h1>
          <div className="loading-skeleton" style={{ width: 120, height: 18, marginTop: 6 }} aria-hidden="true" />
          <div className="detail-head__actions" aria-hidden="true">
            {[0, 1, 2, 3].map((key) => (
              <span className="loading-skeleton artist-loading__action" style={artistLoadingStyles.action} key={key} />
            ))}
          </div>
        </div>
      </div>
      <section className="section artist-loading__about" aria-hidden="true">
        <div className="section-head"><div><h2 className="section-title">{t('artist.about')}</h2></div></div>
        <div className="loading-skeleton artist-loading__bio" style={artistLoadingStyles.bio} />
        <div className="loading-skeleton artist-loading__bio artist-loading__bio--short" style={{ ...artistLoadingStyles.bio, ...artistLoadingStyles.shortBio }} />
      </section>
      <section className="section artist-loading__tracks-section" aria-hidden="true">
        <div className="section-head"><div><h2 className="section-title">{t('artist.topTracks')}</h2></div></div>
        <div className="list-stack artist-loading__tracks" style={artistLoadingStyles.tracks}>
          {Array.from({ length: 10 }, (_, index) => (
            <div className="loading-skeleton artist-loading__track" style={artistLoadingStyles.track} key={index} />
          ))}
        </div>
      </section>
      <section className="section" aria-hidden="true">
        <div className="section-head"><div><h2 className="section-title">{t('artist.albums')}</h2></div></div>
        <div className="grid-cards artist-loading__albums" style={artistLoadingStyles.albums}>
          {Array.from({ length: 4 }, (_, index) => (
            <div className="loading-skeleton artist-loading__album" style={artistLoadingStyles.album} key={index} />
          ))}
        </div>
      </section>
    </div>
  )
}

export function DetailLoadError({ onRetry }) {
  const { t } = useI18n()
  return (
    <div>
      <div className="page-head">
        <h1 className="page-head__title">{t('common.loadFailed')}</h1>
      </div>
      <EmptyState
        title={t('common.loadFailed')}
        action={<button type="button" className="btn btn-primary" onClick={onRetry}>{t('common.retry')}</button>}
      />
    </div>
  )
}

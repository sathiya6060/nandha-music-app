// Artist self-service: submit a track (item 17, 29 Nov 2026).
//
// A signed-in artist (an artists row with owner_id = the user — the
// admin links the profile in /admin/artists) submits title + genre +
// audio (+ optional cover) into the review queue. The track is saved
// as draft + review_status 'pending'; the admin approves/rejects it
// from /admin/review. The artist can never publish directly — the DB
// guard trigger (013) clamps that server-side.
//
// The page also lists the artist's own submissions with their review
// state, and a preview-link button per draft so the artist can share
// an unlisted listen link before approval.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth.jsx'
import { useI18n } from '../lib/i18n.js'
import { supabase } from '../lib/supabase.js'
import { useTracks } from '../lib/supabaseCatalog.js'
import { submitTrackForReview } from '../lib/supabaseAdmin.js'
import { createPreviewLink } from '../lib/previewToken.js'
import { setPageMeta, resetPageMeta } from '../lib/pageMeta.js'
import { captureEvent, logEvent } from '../lib/posthog.js'
import { DetailLoading } from '../components/DetailStates.jsx'
import EmptyState from '../components/EmptyState.jsx'
import { isAppMessage } from '../lib/admin/adminErrors.js'

const GENRES = ['Melody', 'Love', 'Devotional', 'Siddhar', 'Sivan']

const REVIEW_LABEL_KEYS = {
  pending: 'submit.reviewPending',
  approved: 'submit.reviewApproved',
  rejected: 'submit.reviewRejected',
}

export default function SubmitTrack() {
  const { t } = useI18n()
  const { user, loading } = useAuth()
  const [artists, setArtists] = useState(null)
  const [artistsError, setArtistsError] = useState('')
  const [artistId, setArtistId] = useState('')
  const [titleEn, setTitleEn] = useState('')
  const [titleTa, setTitleTa] = useState('')
  const [genre, setGenre] = useState('Melody')
  const [releaseDate, setReleaseDate] = useState('')
  const [audioFile, setAudioFile] = useState(null)
  const [coverFile, setCoverFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [submittedTitle, setSubmittedTitle] = useState('')
  const [copiedId, setCopiedId] = useState(null)

  useEffect(() => {
    setPageMeta({ title: t('submit.title') })
    return resetPageMeta
  }, [t])

  const { data: sbTracks, refetch: refetchTracks } = useTracks({ publishedOnly: false })

  useEffect(() => {
    if (!user?.id || !supabase) return undefined
    let cancelled = false
    // Migration 040 hides artists.owner_id from API readers, so the
    // own-profiles lookup goes through the my_artist_profiles() RPC
    // (returns only the caller's id/name rows) instead of filtering
    // the artists table by owner_id from the client.
    void supabase
      .rpc('my_artist_profiles')
      .then(({ data, error: fetchError }) => {
        if (cancelled) return
        if (fetchError) {
          // SECURITY FIX (review): never show raw DB error text.
          setArtistsError(t('submit.loadFailed'))
          setArtists([])
          return
        }
        setArtists(Array.isArray(data) ? data : [])
      })
    return () => {
      cancelled = true
    }
  }, [user?.id, t])

  // Default artist is derived during render (first owned profile)
  // instead of synced in an effect — the select and the submit both
  // read effectiveArtistId.
  const effectiveArtistId = artistId || artists?.[0]?.id || ''

  const mySubmissions = useMemo(() => {
    if (!user?.id) return []
    const owned = new Set((artists ?? []).map((a) => a.id))
    return (sbTracks ?? []).filter(
      (tr) => tr.submittedBy === user.id || (tr.artistId && owned.has(tr.artistId)),
    )
  }, [sbTracks, artists, user])

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setSubmittedTitle('')
    if (!user?.id) return
    setBusy(true)
    try {
      const saved = await submitTrackForReview(
        { titleEn, titleTa, artistId: effectiveArtistId, genre, releaseDate: releaseDate || null },
        { audioFile, coverFile, userId: user.id },
      )
      setSubmittedTitle(saved.titleEn || saved.titleTa || titleEn || titleTa)
      captureEvent('track_submitted', { genre, has_audio: Boolean(audioFile), has_cover: Boolean(coverFile) })
      logEvent('info', 'track submitted for review', { genre, has_audio: Boolean(audioFile), has_cover: Boolean(coverFile) })
      setTitleEn('')
      setTitleTa('')
      setReleaseDate('')
      setAudioFile(null)
      setCoverFile(null)
      await refetchTracks()
    } catch (err) {
      logEvent('error', 'track submission failed', { app_message: isAppMessage(err) })
      setError(isAppMessage(err) ? err.message : t('submit.failed'))
    } finally {
      setBusy(false)
    }
  }

  async function handlePreviewLink(track) {
    if (!track.dbId) return
    try {
      const link = await createPreviewLink(track.dbId, track.slug || track.id)
      await navigator.clipboard.writeText(link.url)
      setCopiedId(track.dbId)
      setTimeout(() => setCopiedId((v) => (v === track.dbId ? null : v)), 3000)
    } catch {
      setError(t('admin.previewFailed'))
    }
  }

  if (loading) return <DetailLoading />

  if (!user) {
    return (
      <div>
        <div className="page-head">
          <h1 className="page-head__title">{t('submit.title')}</h1>
        </div>
        <EmptyState
          title={t('submit.signInRequired')}
          message={t('submit.signInHint')}
          action={<Link className="btn btn-primary" to="/login">{t('common.signIn')}</Link>}
        />
      </div>
    )
  }

  return (
    <div>
      <div className="page-head">
        <h1 className="page-head__title">{t('submit.title')}</h1>
        <p className="page-head__sub">{t('submit.hint')}</p>
      </div>

      {artistsError && <p role="alert" className="form-error">{artistsError}</p>}
      {artists !== null && artists.length === 0 && (
        <p role="status" className="form-error">{t('submit.noArtistProfile')}</p>
      )}

      <form onSubmit={handleSubmit} className="inline-form" style={{ flexDirection: 'column', alignItems: 'stretch', maxWidth: 560 }}>
        <label>
          <span>{t('admin.artist')}</span>
          <select name="submittrack-select-1" className="input" value={effectiveArtistId} onChange={(e) => setArtistId(e.target.value)} disabled={!artists || artists.length === 0}>
            {(artists ?? []).map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </label>
        <label>
          <span>{t('admin.titleEn')}</span>
          <input name="submittrack-input-2" className="input" value={titleEn} onChange={(e) => setTitleEn(e.target.value)} placeholder={t('admin.titleEn')} />
        </label>
        <label>
          <span>{t('admin.titleTa')}</span>
          <input name="submittrack-input-3" className="input" value={titleTa} onChange={(e) => setTitleTa(e.target.value)} placeholder={t('admin.titleTa')} />
        </label>
        <label>
          <span>{t('admin.genre')}</span>
          <select name="submittrack-select-4" className="input" value={genre} onChange={(e) => setGenre(e.target.value)}>
            {GENRES.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>
        </label>
        <label>
          <span>{t('admin.releaseDate')}</span>
          <input name="submittrack-input-5" type="date" className="input" value={releaseDate} onChange={(e) => setReleaseDate(e.target.value)} />
        </label>
        <label>
          <span>{t('admin.audioFile')}</span>
          <input name="submittrack-input-6"
            type="file"
            accept="audio/mpeg,audio/mp3,.mp3"
            className="input"
            onChange={(e) => setAudioFile(e.target.files?.[0] || null)}
          />
        </label>
        <label>
          <span>{t('admin.coverFile')}</span>
          <input name="submittrack-input-7"
            type="file"
            accept="image/*"
            className="input"
            onChange={(e) => setCoverFile(e.target.files?.[0] || null)}
          />
        </label>
        {error && <p role="alert" className="form-error">{error}</p>}
        {submittedTitle && (
          <p role="status" style={{ color: 'var(--gold, #F59E0B)' }}>
            {t('submit.submitted', { title: submittedTitle })}
          </p>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy || !artists || artists.length === 0}>
          {busy ? t('common.loading') : t('submit.submit')}
        </button>
      </form>

      {mySubmissions.length > 0 && (
        <section style={{ marginTop: 32 }}>
          <h2>{t('submit.mySubmissions')}</h2>
          <div className="list-stack">
            {mySubmissions.map((tr) => (
              <div key={tr.dbId || tr.id} style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ minWidth: 0, flex: '1 1 200px' }}>
                  <strong>{tr.titleTa || tr.titleEn || tr.id}</strong>
                  {tr.titleEn && tr.titleTa ? ` · ${tr.titleEn}` : ''}
                  {tr.reviewNote ? ` — ${tr.reviewNote}` : ''}
                </span>
                <span className="badge">{t(REVIEW_LABEL_KEYS[tr.reviewStatus] || 'submit.reviewPending')}</span>
                {(tr.status === 'draft' || tr.status === 'scheduled') && tr.dbId && (
                  <button type="button" className="btn btn-ghost" onClick={() => handlePreviewLink(tr)}>
                    {copiedId === tr.dbId ? t('player.copied') : t('admin.previewLink')}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

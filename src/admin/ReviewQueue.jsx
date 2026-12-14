// Admin review queue (item 17, 29 Nov 2026).
//
// Artist submissions arrive as tracks with review_status 'pending'
// (the DB guard trigger forces it). The admin approves — which
// relocates the submission audio to the live audio/<slug>.mp3 path
// before flipping the review — or rejects with a note the artist can
// see on /submit. Approving does NOT publish: the track stays a
// draft until the admin publishes it (status stays theirs to set).
import { useMemo, useState } from 'react'
import { useTracks } from '../lib/supabaseCatalog.js'
import { reviewTrack } from '../lib/supabaseAdmin.js'
import { useAuth } from '../lib/auth.jsx'
import { useI18n } from '../lib/i18n.js'
import { useToast } from '../lib/toast.jsx'
import { useToday } from './lib/useToday.js'
import { isAppMessage } from '../lib/admin/adminErrors.js'

export default function ReviewQueue() {
  const { t, lang } = useI18n()
  const { user } = useAuth()
  const showToast = useToast()
  const { data: sbTracks, isLoading, refetch } = useTracks({ publishedOnly: false })
  const today = useToday()
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')
  const [rejectingId, setRejectingId] = useState(null)
  const [note, setNote] = useState('')

  const pending = useMemo(
    () => (sbTracks ?? []).filter((tr) => tr.reviewStatus === 'pending'),
    [sbTracks],
  )

  async function decide(track, decision, reviewNote) {
    setError('')
    setBusyId(track.dbId || track.id)
    try {
      await reviewTrack(track.dbId || track.id, decision, {
        note: reviewNote || '',
        reviewerId: user?.id || null,
      })
      showToast(
        decision === 'approved'
          ? t('admin.reviewApproved', { title: track.titleTa || track.titleEn || track.id })
          : t('admin.reviewRejected', { title: track.titleTa || track.titleEn || track.id }),
      )
      setRejectingId(null)
      setNote('')
      await refetch()
    } catch (err) {
      setError(isAppMessage(err) ? err.message : t('admin.reviewFailed'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="admin-page">
      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">{t('admin.reviewQueue')}</h1>
          <p className="admin-subtitle">{t('admin.reviewQueueHint')}</p>
        </div>
      </div>

      {error && (
        <div className="admin-notice admin-notice-warn" role="alert" aria-live="polite">
          {error}
        </div>
      )}

      {isLoading ? (
        <p className="admin-muted">{t('common.loading')}</p>
      ) : pending.length === 0 ? (
        <p className="admin-muted">{t('admin.reviewEmpty')}</p>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">{t('admin.title')}</th>
                <th scope="col">{t('admin.artist')}</th>
                <th scope="col">{t('admin.genre')}</th>
                <th scope="col">{t('admin.audioFile')}</th>
                <th scope="col">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {pending.map((tr) => (
                <tr key={tr.dbId || tr.id}>
                  <td>
                    <span className="admin-cell-main">{tr.titleTa || '—'}</span>
                    <span className="admin-cell-sub">{tr.titleEn || ''}</span>
                  </td>
                  <td>{tr.artist || '—'}</td>
                  <td>{tr.genre || '—'}</td>
                  <td>{tr.audio128 || tr.audio320 ? t('common.yes') : t('common.no')}</td>
                  <td>
                    <div className="admin-row-actions">
                      <button
                        type="button"
                        className="admin-btn admin-btn-small"
                        disabled={busyId === (tr.dbId || tr.id)}
                        onClick={() => decide(tr, 'approved', '')}
                      >
                        {t('admin.approve')}
                      </button>
                      <button
                        type="button"
                        className="admin-btn admin-btn-small admin-btn-danger"
                        disabled={busyId === (tr.dbId || tr.id)}
                        onClick={() => {
                          setRejectingId(tr.dbId || tr.id)
                          setNote('')
                        }}
                      >
                        {t('admin.reject')}
                      </button>
                    </div>
                    {rejectingId === (tr.dbId || tr.id) && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault()
                          void decide(tr, 'rejected', note)
                        }}
                        style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}
                      >
                        <label className="admin-field-label" htmlFor={`reject-note-${tr.dbId || tr.id}`}>
                          {t('admin.reviewNote')}
                        </label>
                        <input
                          id={`reject-note-${tr.dbId || tr.id}`}
                          className="admin-input"
                          value={note}
                          maxLength={500}
                          onChange={(e) => setNote(e.target.value)}
                          placeholder={t('admin.reviewNotePlaceholder')}
                        />
                        <button type="submit" className="admin-btn admin-btn-small" disabled={busyId === (tr.dbId || tr.id)}>
                          {t('admin.rejectConfirm')}
                        </button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="admin-muted" style={{ marginTop: 12 }}>
            {pending.length} {t('admin.reviewPendingCount')} · {today.toLocaleDateString(lang)}
          </p>
        </div>
      )}
    </div>
  )
}

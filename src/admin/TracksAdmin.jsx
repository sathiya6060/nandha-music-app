// Tracks admin — paginated table with search, filters, bulk actions.
// Status values are lowercase in the catalog; labels come from locales.
// List scaffolding (search/sort/page/selection/delete) lives in the
// shared useAdminList hook + AdminList components.
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTracks, useAlbums } from '../lib/supabaseCatalog.js'
import {
  supabaseWritesEnabled,
  saveTrackToSupabase,
  deleteTrackFromSupabase,
  adminDeleteErrorMessage,
  withTimeout,
  SAVE_TIMEOUT_MS,
} from '../lib/supabaseAdmin.js'
import { useToast } from '../lib/toast.jsx'
import { createPreviewLink } from '../lib/previewToken.js'
import { triggerScheduledPublish } from '../lib/scheduledPublish.js'
import { useAdminList } from './lib/useAdminList.jsx'
import {
  AdminPageHead,
  AdminErrorNotice,
  AdminToolbar,
  AdminBulkBar,
  AdminListContent,
  AdminFirstColumns,
  AdminTable,
  AdminCards,
  AdminCard,
  AdminPagination,
  AdminDeleteDialogs,
} from './components/AdminList.jsx'
import './lists.css'
import {
  getMergedTracks,
  loadAdminTracks,
  restoreAdminTrack,
  logActivity,
  invalidateCaches,
  STATUS_LABEL_KEYS,
  GENRE_LABEL_KEYS,
  normalizeStatus,
} from '../lib/adminStore.js'
import { useAuth } from '../lib/auth.jsx'
import { useI18n } from '../lib/i18n.js'
import FallbackBanner from './FallbackBanner.jsx'

// Review fix (10 Dec 2026, L1): no 'unlisted' filter — the DB stores
// only draft/scheduled/published, so filtering by Unlisted never
// matched a row. Unpublish saves 'draft' (what the DB stores anyway).
const STATUS_VALUES = ['draft', 'scheduled', 'published']
const GENRES = ['Devotional', 'Love', 'Melody', 'Siddhar', 'Sivan']

function formatDuration(sec) {
  const s = Number(sec) || 0
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// The Edit / Unpublish / Delete action set, rendered identically in
// the table row and the mobile card (the table's deleted-row Restore
// button stays in the page — only the shared set moves here).
// Item 17: drafts/scheduled tracks also get a Preview-link button —
// a signed, 7-day link that renders the track page without
// publishing it (createPreviewLink mints the token).
function TrackActions({ t, tr, isAdmin, onUnpublish, onDelete, onPreviewLink, previewBusy, previewCopiedId }) {
  const isUnpublished = normalizeStatus(tr.status) === 'draft' || normalizeStatus(tr.status) === 'scheduled'
  return (
    <>
      <Link to={`/admin/tracks/${tr.id}/edit`} className="admin-btn admin-btn-small">
        {t('common.edit')}
      </Link>
      {isUnpublished && tr.dbId && (
        <button
          type="button"
          className="admin-btn admin-btn-small"
          onClick={() => onPreviewLink(tr)}
          disabled={previewBusy === tr.id}
        >
          {previewCopiedId === tr.id ? t('player.copied') : t('admin.previewLink')}
        </button>
      )}
      {isAdmin && normalizeStatus(tr.status) === 'published' && (
        <button type="button" className="admin-btn admin-btn-small" onClick={() => onUnpublish(tr)}>
          {t('common.unpublish')}
        </button>
      )}
      {isAdmin && (
        <button type="button" className="admin-btn admin-btn-small admin-btn-danger" onClick={() => onDelete(tr)}>
          {t('common.delete')}
        </button>
      )}
    </>
  )
}

export default function TracksAdmin() {
  const navigate = useNavigate()
  const { user, isAdmin } = useAuth()
  const { t, lang } = useI18n()
  const [albumFilter, setAlbumFilter] = useState('all')
  const [genreFilter, setGenreFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [showDeleted, setShowDeleted] = useState(false)
  // Item 10 (29 Nov 2026): the local overrides live in state, so
  // the merged-list memo below depends on data it actually reads
  // (react-hooks/exhaustive-deps) instead of on a version counter.
  const [localTracks, setLocalTracks] = useState(() => loadAdminTracks())
  const showToast = useToast()
  // Item 17: scheduler manual trigger + preview-link copy state.
  const [publishDueState, setPublishDueState] = useState('')
  const [previewBusy, setPreviewBusy] = useState(null)
  const [previewCopiedId, setPreviewCopiedId] = useState(null)

  const statusLabel = (s) => t(STATUS_LABEL_KEYS[normalizeStatus(s)] || 'admin.statusDraft')
  const genreLabel = (g) => (GENRE_LABEL_KEYS[g] ? t(GENRE_LABEL_KEYS[g]) : g || '—')

  // Supabase read layer (B1, all statuses for admin); local overrides
  // merge over the DB list — no static fallback (28 Nov 2026).
  const { data: sbTracks, isLoading: tracksLoading, refetch: refetchTracks } = useTracks({ publishedOnly: false })
  const { data: sbAlbums, isLoading: albumsLoading, refetch: refetchAlbums } = useAlbums()
  const adminTracks = useMemo(() => getMergedTracks(sbTracks ?? [], localTracks), [localTracks, sbTracks])
  const albumOptions = sbAlbums ?? []
  // Page-specific filters (search/sort/page/selection live in the hook).
  const preFiltered = useMemo(
    () =>
      adminTracks.filter((tr) => {
        if (!showDeleted && tr.status === 'deleted') return false
        if (showDeleted && tr.status !== 'deleted') return false
        if (albumFilter !== 'all' && tr.albumId !== albumFilter && tr.album !== albumFilter) return false
        if (genreFilter !== 'all' && tr.genre !== genreFilter) return false
        if (statusFilter !== 'all' && normalizeStatus(tr.status) !== statusFilter) return false
        return true
      }),
    [adminTracks, albumFilter, genreFilter, statusFilter, showDeleted],
  )
  const list = useAdminList({
    t,
    user,
    isAdmin,
    showToast,
    rows: preFiltered,
    searchFilter: (tr, q) =>
      !q ||
      [tr.titleTa, tr.titleEn, tr.artist, tr.album, tr.genre]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
    sortValue: (tr, key) => {
      if (key === 'title') return tr.titleTa || tr.titleEn || ''
      if (key === 'artist') return tr.artist || ''
      if (key === 'album') return tr.album || ''
      if (key === 'plays') return Number(tr.plays || 0)
      return ''
    },
    sortKind: (key) => (key === 'plays' ? 'number' : 'text'),
    initialSort: { key: 'title', dir: 'asc' },
    bumpVersion: () => setLocalTracks(loadAdminTracks()),
  })

  const bulkSetStatus = async (status) => {
    if (list.selected.size === 0) return
    // H3: defense in depth — RLS is the real gate, but a non-admin
    // must never reach the write loop at all.
    if (!isAdmin) {
      list.setError(t('admin.notAdmin'))
      return
    }
    list.setError('')
    // Supabase path (B1): Unpublish saves 'draft' (DB check allows
    // draft/scheduled/published only). A failed write is reported
    // with a clear message — no silent local fallback. Review fix
    // (10 Dec 2026, M2): publishing a pending/rejected submission is
    // refused by saveTrackToSupabase and lands in the failed list.
    if (supabaseWritesEnabled()) {
      // M33: keep going through failures and report per-track — the
      // old loop broke on the first failure, leaving earlier tracks
      // published with only a count reported. H1: tracks are saved
      // by slug as well as by dbId (local-override tracks have no
      // dbId but do have a DB row), so nothing is silently skipped.
      let done = 0
      const failed = []
      for (const id of list.selected) {
        const track = adminTracks.find((tr) => tr.id === id)
        if (!track) {
          failed.push(id)
          continue
        }
        try {
          await saveTrackToSupabase({ ...track, status })
          done += 1
        } catch {
          failed.push(track.titleTa || track.titleEn || track.id)
        }
      }
      if (done > 0) {
        logActivity({
          actor: user?.email || 'Admin',
          action: `Bulk ${status === 'published' ? 'published' : 'unpublished'} tracks`,
          detail: `${done} track(s) → ${status}`,
        })
        showToast(t('admin.bulkStatusSet', { count: done, status: statusLabel(status) }))
      }
      if (failed.length > 0) {
        list.setError(t('admin.bulkStatusFailed', { count: failed.length, titles: failed.join(', ') }))
      }
      list.clearSelection()
      list.bumpVersion()
      return
    }
    // Admin is Supabase-only (27 Nov 2026): no local fallback.
    list.setError(t('admin.dbNotConnected'))
  }

  // Delete is a hard delete in the DB — there is no soft-delete to
  // undo, so no Undo toast is offered (saying so honestly instead
  // of faking one).
  const handleDelete = (track) => {
    list.setConfirmState({ kind: 'delete', item: track })
  }

  const doDeleteTrack = (track) =>
    list.deleteOne({
      item: track,
      label: track.titleTa || track.titleEn || track.id,
      deleteFn: deleteTrackFromSupabase,
      activity: 'Deleted track',
      refetch: refetchTracks,
    })

  const doBulkDelete = () =>
    list.deleteSelected({
      items: adminTracks,
      getLabel: (tr) => tr.titleTa || tr.titleEn || tr.id,
      deleteFn: deleteTrackFromSupabase,
      activity: 'Bulk deleted tracks',
      bulkUnit: 'track(s)',
      refetch: refetchTracks,
    })

  // Row-level Unpublish: prefer unpublishing over deleting a
  // published track. Uses the existing save path.
  const handleUnpublish = async (track) => {
    const title = track.titleTa || track.titleEn || track.id
    if (!isAdmin) {
      list.setError(t('admin.notAdmin'))
      return
    }
    list.setError('')
    if (!supabaseWritesEnabled()) {
      list.setError(t('admin.dbNotConnected'))
      return
    }
    try {
      await withTimeout(
        saveTrackToSupabase({ ...track, status: 'draft' }),
        SAVE_TIMEOUT_MS,
        'Track unpublish',
      )
    } catch (err) {
      list.setError(err?.code === 'timeout' ? t('admin.saveTimeout') : adminDeleteErrorMessage(err, t))
      return
    }
    logActivity({ actor: user?.email || 'Admin', action: 'Unpublished track', detail: title })
    await refetchTracks()
    showToast(t('admin.trackUnpublished', { title }))
    list.bumpVersion()
  }

  const handleRestore = async (track) => {
    const title = track.titleTa || track.titleEn || track.id
    restoreAdminTrack(track.id)
    logActivity({ actor: user?.email || 'Admin', action: 'Restored track', detail: title })
    await invalidateCaches(track.id)
    await refetchTracks()
    showToast(t('admin.trackRestored', { title }))
    list.bumpVersion()
  }

  const deleteTrack = list.confirmState?.item

  // Item 17: "Publish due now" — the manual trigger for the
  // publish-scheduled Edge Function (the hourly GitHub Actions cron
  // is the normal trigger). Admin-only; the function itself enforces
  // it again server-side (401 anon / 403 non-admin).
  const handlePublishDue = async () => {
    if (!isAdmin) {
      list.setError(t('admin.notAdmin'))
      return
    }
    setPublishDueState(t('admin.publishDueRunning'))
    const result = await triggerScheduledPublish()
    if (!result.ok) {
      setPublishDueState('')
      list.setError(t('admin.publishDueFailed'))
      return
    }
    await refetchTracks()
    setPublishDueState('')
    showToast(
      result.count > 0
        ? t('admin.publishDueDone', { count: result.count, titles: result.published.join(', ') })
        : t('admin.publishDueNone'),
    )
    list.bumpVersion()
  }

  // Item 17: mint a signed 7-day preview link and copy it. The link
  // renders the draft track page without publishing it.
  const handlePreviewLink = async (track) => {
    if (!track.dbId) return
    setPreviewBusy(track.id)
    try {
      const link = await createPreviewLink(track.dbId, track.slug || track.id)
      await navigator.clipboard.writeText(link.url)
      setPreviewCopiedId(track.id)
      showToast(t('admin.previewCopied'))
      setTimeout(() => setPreviewCopiedId((v) => (v === track.id ? null : v)), 3000)
    } catch {
      list.setError(t('admin.previewFailed'))
    } finally {
      setPreviewBusy(null)
    }
  }

  return (
    <div className="admin-page">
      <AdminPageHead
        title={t('admin.tracks')}
        subtitle={t('admin.tracksFound', { visible: list.visible.length, total: adminTracks.length })}
        newLabel={t('admin.newTrack')}
        onNew={() => navigate('/admin/tracks/new')}
      />

      <AdminErrorNotice
        error={list.error}
        role="alert"
        retryLabel={t('admin.fallbackRetry')}
        onRetry={() => {
          list.setError('')
          void refetchTracks()
          void refetchAlbums()
        }}
      />

      <FallbackBanner
        loading={tracksLoading || albumsLoading}
        onRetry={() => {
          void refetchTracks()
          void refetchAlbums()
        }}
      />

      <AdminToolbar t={t} list={list} searchPlaceholder={t('admin.searchTracks')} searchLabel={t('admin.searchTracks')}>
        <select name="tracksadmin-select-1" className="admin-input" value={albumFilter} onChange={(e) => { setAlbumFilter(e.target.value); list.setPage(1) }} aria-label={t('admin.allAlbums')}>
          <option value="all">{t('admin.allAlbums')}</option>
          {albumOptions.map((a) => (
            <option key={a.id} value={a.id}>
              {a.titleTa || a.titleEn || a.id}
            </option>
          ))}
        </select>
        <select name="tracksadmin-select-2" className="admin-input" value={genreFilter} onChange={(e) => { setGenreFilter(e.target.value); list.setPage(1) }} aria-label={t('admin.allGenres')}>
          <option value="all">{t('admin.allGenres')}</option>
          {GENRES.map((g) => (
            <option key={g} value={g}>{genreLabel(g)}</option>
          ))}
        </select>
        <select name="tracksadmin-select-3" className="admin-input" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); list.setPage(1) }} aria-label={t('admin.allStatuses')}>
          <option value="all">{t('admin.allStatuses')}</option>
          {STATUS_VALUES.map((s) => (
            <option key={s} value={s}>{statusLabel(s)}</option>
          ))}
        </select>
        <label className="admin-check-label">
          <input name="tracksadmin-input-4" type="checkbox" checked={showDeleted} onChange={(e) => { setShowDeleted(e.target.checked); list.setPage(1) }} />
          {t('admin.statusDeleted')}
        </label>
        <button type="button" className="admin-btn admin-btn-small" onClick={handlePublishDue} disabled={Boolean(publishDueState)}>
          {publishDueState || t('admin.publishDue')}
        </button>
      </AdminToolbar>

      <AdminBulkBar t={t} list={list}>
        <button type="button" className="admin-btn admin-btn-small" onClick={() => bulkSetStatus('published')}>
          {t('common.publish')}
        </button>
        <button type="button" className="admin-btn admin-btn-small" onClick={() => bulkSetStatus('draft')}>
          {t('common.unpublish')}
        </button>
        <button type="button" className="admin-btn admin-btn-small admin-btn-danger" onClick={() => list.setConfirmState({ kind: 'bulkDelete' })}>
          {t('admin.bulkDelete')}
        </button>
        <button type="button" className="admin-btn admin-btn-small admin-btn-ghost" onClick={() => list.clearSelection()}>
          {t('common.cancel')}
        </button>
      </AdminBulkBar>

      <AdminListContent
        t={t}
        list={list}
        loading={tracksLoading}
        empty={{
          title: t('admin.noTracksFound'),
          hint: t('admin.noTracksFoundHint'),
          actionLabel: t('admin.addFirstTrack'),
          onAction: () => navigate('/admin/tracks/new'),
        }}
      >
        <AdminTable
          list={list}
          selectAllLabel={t('admin.tracks')}
          columns={
            <>
              <AdminFirstColumns list={list} coverLabel={t('admin.cover')} sortKey="title" sortLabel={t('admin.title')} />
              <th scope="col" aria-sort={list.ariaSort('artist')}>{list.sortHeader('artist', t('admin.artist'))}</th>
              <th scope="col" aria-sort={list.ariaSort('album')}>{list.sortHeader('album', t('admin.album'))}</th>
              <th scope="col">{t('admin.genre')}</th>
              <th scope="col">{t('admin.status')}</th>
              <th scope="col" aria-sort={list.ariaSort('plays')}>{list.sortHeader('plays', t('admin.plays'))}</th>
              <th scope="col">{t('common.actions')}</th>
            </>
          }
        >
            {list.pageRows.map((tr) => (
              <tr key={tr.id}>
                <td>
                  <input name="tracksadmin-input-5" type="checkbox" checked={list.selected.has(tr.id)} onChange={() => list.toggleSelect(tr.id)} aria-label={tr.titleTa || tr.titleEn || tr.id} />
                </td>
                <td>
                  {tr.cover ? (
                    <img src={tr.cover} alt="" className="admin-thumb" />
                  ) : (
                    <img src="/assets/nandha-logo-192.png" alt="" className="admin-thumb admin-thumb-logo" />
                  )}
                </td>
                <td>
                  <span className="admin-cell-main">{tr.titleTa || '—'}</span>
                  <span className="admin-cell-sub">
                    {tr.titleEn || ''}
                    {tr.durationSec ? ` · ${formatDuration(tr.durationSec)}` : ''}
                  </span>
                </td>
                <td>{tr.artist || '—'}</td>
                <td>{tr.album || '—'}</td>
                <td>{genreLabel(tr.genre)}</td>
                <td>
                  <span className={`admin-badge admin-badge-${normalizeStatus(tr.status)}`}>
                    {statusLabel(tr.status)}
                  </span>
                  {tr.reviewStatus === 'pending' && (
                    <span className="admin-badge admin-badge-scheduled"> {t('admin.inReview')}</span>
                  )}
                  {normalizeStatus(tr.status) === 'scheduled' && (tr.scheduledAt || tr.releaseDate) && (
                    <span className="admin-cell-sub"> {tr.scheduledAt || tr.releaseDate}</span>
                  )}
                </td>
                <td>{Number(tr.plays || 0).toLocaleString(lang)}</td>
                <td>
                  <div className="admin-row-actions">
                    {tr.status === 'deleted' ? (
                      <button type="button" className="admin-btn admin-btn-small" onClick={() => handleRestore(tr)}>
                        {t('common.restore')}
                      </button>
                    ) : (
                      <TrackActions t={t} tr={tr} isAdmin={isAdmin} onUnpublish={handleUnpublish} onDelete={handleDelete} onPreviewLink={handlePreviewLink} previewBusy={previewBusy} previewCopiedId={previewCopiedId} />
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </AdminTable>
          <AdminCards>
            {list.pageRows.map((tr) => (
              <AdminCard
                key={tr.id}
                thumb={
                  tr.cover ? (
                    <img src={tr.cover} alt="" className="list-card-thumb" />
                  ) : (
                    <img src="/assets/nandha-logo-192.png" alt="" className="list-card-thumb" />
                  )
                }
                title={tr.titleTa || tr.titleEn || '—'}
                sub={
                  <>
                    {tr.titleEn && tr.titleTa ? tr.titleEn : ''}{tr.artist ? ` · ${tr.artist}` : ''}
                  </>
                }
                meta={
                  <>
                    <span className={`admin-badge admin-badge-${normalizeStatus(tr.status)}`}>
                      {statusLabel(tr.status)}
                    </span>
                    {tr.reviewStatus === 'pending' && (
                      <span className="admin-badge admin-badge-scheduled"> {t('admin.inReview')}</span>
                    )}
                    {normalizeStatus(tr.status) === 'scheduled' && (tr.scheduledAt || tr.releaseDate) && (
                      <span className="admin-cell-sub">{tr.scheduledAt || tr.releaseDate}</span>
                    )}
                  </>
                }
                menuLabel={`${t('common.actions')} — ${tr.titleTa || tr.titleEn || tr.id}`}
              >
                <TrackActions t={t} tr={tr} isAdmin={isAdmin} onUnpublish={handleUnpublish} onDelete={handleDelete} onPreviewLink={handlePreviewLink} previewBusy={previewBusy} previewCopiedId={previewCopiedId} />
              </AdminCard>
            ))}
          </AdminCards>
      </AdminListContent>

      <AdminDeleteDialogs
        t={t}
        list={list}
        deleteTitle={t('admin.confirmDelete', { title: deleteTrack?.titleTa || deleteTrack?.titleEn || deleteTrack?.id || '' })}
        deleteBody={t('admin.deleteNoUndo')}
        onConfirmDelete={doDeleteTrack}
        onConfirmBulkDelete={doBulkDelete}
      />

      <AdminPagination t={t} list={list} />
    </div>
  )
}

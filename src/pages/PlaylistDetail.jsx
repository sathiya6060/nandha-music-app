import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useI18n, localizedTitle, localizedDescription } from '../lib/i18n.js'
import { moveVisibleItem } from '../lib/playlistOrder.js'
import { usePlaylists, useTracks } from '../lib/supabaseCatalog.js'
import { getUserPlaylists } from '../lib/libraryData.js'
import { renamePlaylist, deletePlaylist, removeTrackFromPlaylist, reorderPlaylistTracks } from '../lib/userPlaylists.js'
import { useToast } from '../lib/toast.jsx'
import TrackRow from '../components/TrackRow.jsx'
import EmptyState from '../components/EmptyState.jsx'
import { DetailLoading, DetailLoadError } from '../components/DetailStates.jsx'
import ConfirmDialog from '../admin/components/ConfirmDialog.jsx'
import Icon from '../components/Icons.jsx'
import { usePlayer } from '../player/usePlayer.js'
import { setPageMeta, resetPageMeta } from '../lib/pageMeta.js'

function findPlaylist(id, curatedList, userList) {
  const curated = curatedList.find((p) => String(p.id) === String(id))
  if (curated) return { ...curated, isUser: false }
  const user = userList.find((p) => String(p.id) === String(id))
  return user ? { ...user, isUser: true } : null
}

function playlistTrackIds(p) {
  if (Array.isArray(p.trackIds)) return p.trackIds
  if (Array.isArray(p.tracks)) return p.tracks.map((tr) => (typeof tr === 'string' ? tr : tr.id))
  return []
}

function tracksInOrder(orderedIds, orderOverride, allTracks) {
  const ids = orderOverride || orderedIds
  const byId = new Map(allTracks.map((tr) => [String(tr.id), tr]))
  return ids.map((id) => byId.get(String(id))).filter(Boolean)
}

/**
 * Route '/playlist/:id' — header (cover collage placeholder), track list
 * with up/down reorder buttons (persisted for user playlists), play-all,
 * share button (copies the page URL).
 */

// Stable empty list: `sbX ?? []` mints a fresh array every render,
// which re-runs the effect below and trips exhaustive-deps.
const EMPTY_LIST = []

export default function PlaylistDetail() {
  const { t, tp, lang } = useI18n()
  const { id } = useParams()
  const navigate = useNavigate()
  const showToast = useToast()
  const player = usePlayer()
  // Supabase read layer (B1) only — no static fallback (28 Nov 2026):
  // while the DB answers, the playlist has not resolved yet and the
  // loading state below shows; when the DB fails, the error state
  // shows. (User playlists resolve from localStorage at once.)
  const { data: sbPlaylists, isLoading: playlistsLoading, isError: playlistsError, refetch: refetchPlaylists } = usePlaylists()
  const { data: sbTracks, isLoading: tracksLoading, isError: tracksError, refetch: refetchTracks } = useTracks()
  const curatedPlaylists = sbPlaylists ?? EMPTY_LIST
  const allTracks = sbTracks ?? EMPTY_LIST
  // Item 10 (29 Nov 2026): the playlist is derived, not state —
  // findPlaylist is pure (localStorage read + list lookup), so the
  // memo recomputes exactly when the old effect re-ran ([id,
  // curatedPlaylists]). The user reorder resets when either changes,
  // adjusted during render instead of in an effect
  // (react/set-state-in-effect) — the guard compares the same two
  // values the old effect depended on.
  // Item 10 + item 3 merge (29 Nov 2026): the playlist is derived, not
  // state — but rename / remove mutate localStorage, which neither id
  // nor curatedPlaylists sees. So the user list itself is state
  // (re-read after each mutation below, same as Library.jsx's sync),
  // and the memo genuinely consumes it.
  const [userPlaylists, setUserPlaylists] = useState(() => getUserPlaylists())
  const playlist = useMemo(() => findPlaylist(id, curatedPlaylists, userPlaylists), [id, curatedPlaylists, userPlaylists])
  const [order, setOrder] = useState(null) // user reordering (array of ids)
  const [prevPlaylistKey, setPrevPlaylistKey] = useState({ id, curatedPlaylists })
  if (prevPlaylistKey.id !== id || prevPlaylistKey.curatedPlaylists !== curatedPlaylists) {
    setPrevPlaylistKey({ id, curatedPlaylists })
    setOrder(null)
  }
  const [shareMsg, setShareMsg] = useState('')
  // Item 3: rename / delete for USER playlists (curated lists get
  // neither — they are owned by the label, not the visitor).
  const [renaming, setRenaming] = useState(false)
  const [renameName, setRenameName] = useState('')
  const [renameError, setRenameError] = useState('')
  const renameInputRef = useRef(null)
  // Focus the rename input when the inline form opens — the same UX
  // autoFocus gave, without the attribute (S9379: autofocus steals
  // focus and hurts accessibility).
  useEffect(() => {
    if (renaming) renameInputRef.current?.focus()
  }, [renaming])
  const [confirmDelete, setConfirmDelete] = useState(false)
  // Drag-reorder state (PT-009): the up/down buttons below remain the
  // keyboard path — drag alone is not keyboard-accessible.
  const [dragIndex, setDragIndex] = useState(null)
  const [dropIndex, setDropIndex] = useState(null)

  const orderedIds = useMemo(
    () => (playlist ? playlistTrackIds(playlist) : []),
    [playlist],
  )
  const orderedTracks = useMemo(
    () => tracksInOrder(orderedIds, order, allTracks),
    [orderedIds, order, allTracks],
  )

  const firstCovers = orderedTracks.slice(0, 4).map((tr) => tr.cover).filter(Boolean)

  // Per-route title + OG tags (S7). Cleanup restores site defaults.
  useEffect(() => {
    if (!playlist) return undefined
    setPageMeta({
      title: localizedTitle(playlist, lang),
      description: localizedDescription(playlist, lang) || `${localizedTitle(playlist, lang)} | Nandha Music`,
      // M1: OG/social gets the original full-size cover.
      image: playlist.coverOg || playlist.cover || firstCovers[0],
      url: `/playlist/${playlist.id}`,
    })
    return resetPageMeta
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playlist, lang])

  // M17: while the lists are still loading and the playlist has not
  // resolved yet, show a loading state — never "No results found".
  if ((playlistsLoading || tracksLoading) && !playlist) {
    return <DetailLoading />
  }

  if ((playlistsError || tracksError) && !playlist) {
    return <DetailLoadError onRetry={() => { void refetchPlaylists(); void refetchTracks() }} />
  }

  if (!playlist) {
    return (
      <div>
        <div className="page-head">
          <h1 className="page-head__title">{t('common.noResults')}</h1>
        </div>
        <EmptyState
          title={t('common.noResults')}
          message={t('common.tryDifferent')}
          action={<Link className="btn btn-primary" to="/playlists">{t('playlists.title')}</Link>}
        />
      </div>
    )
  }

  function applyOrder(next) {
    // M16: reordering a CURATED playlist was silently discarded on
    // refetch (only user playlists persist). Curated order is now
    // disabled outright — see the note under the header — so this
    // only ever runs for user playlists.
    if (!playlist.isUser) return
    // Item 3: the reorder goes through the shared CRUD helper, which
    // validates the order is a permutation (a dropped id would
    // silently lose a track) and syncs it for signed-in users.
    const result = reorderPlaylistTracks(id, next)
    if (result !== 'reordered') {
      showToast?.(t('toast.playlistFailed'))
      return
    }
    setOrder(next)
    showToast?.(t('toast.playlistReordered'))
  }

  // Item 3: rename (user playlists only) — inline form, same 80-char
  // rule as creation; every outcome toasts.
  function submitRename(e) {
    e.preventDefault()
    const result = renamePlaylist(id, renameName)
    if (result === 'nameRequired') { setRenameError(t('playlists.nameRequired')); return }
    if (result === 'nameTooLong') { setRenameError(t('playlists.nameTooLong')); return }
    if (result !== 'renamed') { showToast?.(t('toast.playlistFailed')); return }
    setUserPlaylists(getUserPlaylists())
    setRenaming(false)
    setRenameError('')
    showToast?.(t('toast.playlistRenamed'))
  }

  // Item 3: delete (user playlists only) — confirmed via the shared
  // ConfirmDialog, then back to /playlists with a toast.
  function confirmDeletePlaylist() {
    const result = deletePlaylist(id)
    setConfirmDelete(false)
    if (result !== 'deleted') {
      showToast?.(t('toast.playlistFailed'))
      return
    }
    showToast?.(t('toast.playlistDeleted'))
    navigate('/playlists')
  }

  // Item 3: remove one track from a user playlist (curated lists
  // have no remove button — see the row actions below).
  function handleRemove(trackId) {
    const result = removeTrackFromPlaylist(id, trackId)
    if (result !== 'removed') {
      showToast?.(t('toast.playlistFailed'))
      return
    }
    setUserPlaylists(getUserPlaylists())
    setOrder((o) => (o ? o.filter((t) => String(t) !== String(trackId)) : o))
    showToast?.(t('toast.playlistTrackRemoved'))
  }

  // Review #5 (10 Dec 2026): `index` / `from` / `to` are VISIBLE row
  // positions (orderedTracks), while `ids` may also hold ids hidden
  // from the list (not in the catalog). moveVisibleItem maps the rows
  // to `ids` by track id, so the tapped track is the one that moves.
  // Drag-reorder (PT-009): drop target index is where the track lands.
  // Playback order follows the new order when shuffle is off (playAll
  // plays orderedTracks in order).
  function moveTo(from, to) {
    const ids = order || orderedIds
    const next = moveVisibleItem(ids, orderedTracks.map((tr) => tr.id), from, to)
    if (next === ids) return
    applyOrder(next)
  }

  function move(index, dir) {
    const target = index + dir
    if (target < 0 || target >= orderedTracks.length) return
    moveTo(index, target)
  }

  function playAll() {
    if (orderedTracks.length > 0) player?.play?.(orderedTracks[0], orderedTracks)
  }

  async function share() {
    // FIX (share token leak): share origin + path only — never the
    // query string / hash (tokens, auth fragments).
    const url = `${window.location.origin}${window.location.pathname}`
    try {
      await navigator.clipboard.writeText(url)
      setShareMsg(t('common.copied'))
    } catch {
      try {
        const ta = document.createElement('textarea')
        ta.value = url
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
        setShareMsg(t('common.copied'))
      } catch {
        setShareMsg(url)
      }
    }
  }

  return (
    <div>
      <div className="detail-head">
        {playlist.cover ? (
          <img className="detail-head__cover" src={playlist.cover} alt={`${playlist.titleTa || playlist.title || playlist.titleEn || 'Playlist'} playlist cover`} width={800} height={800} fetchPriority="high" />
        ) : firstCovers.length > 0 ? (
          <span
            className="cover-placeholder cover-placeholder--lg detail-head__cover"
            aria-hidden="true"
            style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', overflow: 'hidden', padding: 0 }}
          >
            {firstCovers.map((c, i) => (
              <img key={i} src={c} alt="" width={400} height={400} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ))}
            {firstCovers.length < 4 && <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '3rem' }}>N</span>}
          </span>
        ) : (
          <span className="cover-placeholder cover-placeholder--lg detail-head__cover" aria-hidden="true" style={{ fontSize: '4rem' }}>N</span>
        )}
        <div style={{ minWidth: 0 }}>
          <p className="badge" style={{ marginBottom: 8 }}>{t('playlists.title')}</p>
          {playlist.isUser && renaming ? (
            <form className="inline-form" onSubmit={submitRename} style={{ marginBottom: 8 }}>
              <label className="sr-only" htmlFor="playlist-rename-name">{t('playlists.namePlaceholder')}</label>
              <input
                id="playlist-rename-name"
                ref={renameInputRef}
                className="input"
                type="text"
                value={renameName}
                onChange={(e) => { setRenameName(e.target.value); setRenameError('') }}
                placeholder={t('playlists.namePlaceholder')}
                maxLength={80}
              />
              <button type="submit" className="btn btn-primary">{t('common.save')}</button>
              <button type="button" className="btn btn-ghost" onClick={() => { setRenaming(false); setRenameError('') }}>{t('common.cancel')}</button>
              {renameError && <p role="alert" className="form-error">{renameError}</p>}
            </form>
          ) : (
            <h1 className="detail-head__title">{localizedTitle(playlist, lang)}</h1>
          )}
          <p className="detail-head__meta">{localizedDescription(playlist, lang)}</p>
          <p className="detail-head__meta">{tp('playlists.tracks', orderedTracks.length)}</p>
          {!playlist.isUser && orderedTracks.length > 0 && (
            <p className="detail-head__meta" style={{ color: 'var(--muted)' }}>{t('playlists.curatedOrder')}</p>
          )}
          <div className="detail-head__actions">
            <button type="button" className="btn btn-primary" onClick={playAll} disabled={orderedTracks.length === 0}>
              {t('common.playAll')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={share}>
              <Icon name="share" size={18} /> {t('common.share')}
            </button>
            {playlist.isUser && !renaming && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => { setRenameName(localizedTitle(playlist, lang)); setRenameError(''); setRenaming(true) }}
              >
                {t('playlists.rename')}
              </button>
            )}
            {playlist.isUser && (
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(true)}>
                {t('playlists.deletePlaylist')}
              </button>
            )}
          </div>
          {shareMsg && <p role="status" style={{ color: 'var(--muted)', fontSize: '0.875rem', margin: '8px 0 0', wordBreak: 'break-all' }}>{shareMsg}</p>}
        </div>
      </div>

      {orderedTracks.length === 0 ? (
        <EmptyState
          title={t('playlists.noSongs')}
          message={t('library.emptyHint')}
          action={<Link className="btn btn-primary" to="/search">{t('search.browse')}</Link>}
        />
      ) : (
        <div className="list-stack">
          {orderedTracks.map((track, i) => (
            <div
              key={track.id}
              className={`playlist-row${dragIndex === i ? ' is-dragging' : ''}${dropIndex === i ? ' is-drop-target' : ''}`}
              style={{ display: 'flex', alignItems: 'center', gap: 4 }}
              draggable={playlist.isUser}
              onDragStart={(e) => {
                if (!playlist.isUser) return
                setDragIndex(i)
                e.dataTransfer.effectAllowed = 'move'
                try { e.dataTransfer.setData('text/plain', String(i)) } catch { /* ignore */ }
              }}
              onDragOver={(e) => {
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                if (dropIndex !== i) setDropIndex(i)
              }}
              onDragLeave={() => setDropIndex((d) => (d === i ? null : d))}
              onDrop={(e) => {
                e.preventDefault()
                // Review #6 (10 Dec 2026): a drop with no drag started in
                // this list (selected text, a link, a file) is ignored —
                // Number('') === 0 used to move track #1.
                if (dragIndex === null) {
                  setDropIndex(null)
                  return
                }
                let from = dragIndex
                try {
                  const raw = e.dataTransfer?.getData('text/plain')
                  const data = raw ? Number(raw) : Number.NaN
                  if (Number.isInteger(data) && data >= 0 && data < orderedTracks.length) from = data
                } catch { /* ignore */ }
                moveTo(from, i)
                setDragIndex(null)
                setDropIndex(null)
              }}
              onDragEnd={() => {
                setDragIndex(null)
                setDropIndex(null)
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <TrackRow track={track} index={i} queue={orderedTracks} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', flexShrink: 0 }} aria-label={`${track.titleTa || track.titleEn}`}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => move(i, -1)} disabled={!playlist.isUser || i === 0} aria-label={`${t('common.moveUp')}: ${track.titleTa || track.titleEn}`} style={{ minHeight: 44, minWidth: 44, padding: '2px 10px' }}>
                  <Icon name="chevronUp" size={18} />
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => move(i, 1)} disabled={!playlist.isUser || i === orderedTracks.length - 1} aria-label={`${t('common.moveDown')}: ${track.titleTa || track.titleEn}`} style={{ minHeight: 44, minWidth: 44, padding: '2px 10px' }}>
                  <Icon name="chevronDown" size={18} />
                </button>
                {playlist.isUser && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleRemove(track.id)} aria-label={`${t('playlists.removeFromPlaylist')}: ${track.titleTa || track.titleEn}`} title={t('playlists.removeFromPlaylist')} style={{ minHeight: 44, minWidth: 44, padding: '2px 10px' }}>
                    <Icon name="close" size={18} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <ConfirmDialog
        open={confirmDelete}
        title={t('playlists.deletePlaylist')}
        body={t('playlists.deleteConfirm', { title: localizedTitle(playlist, lang) })}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        danger
        onConfirm={confirmDeletePlaylist}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  )
}

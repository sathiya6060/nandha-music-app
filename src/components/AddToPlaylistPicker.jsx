// Add-to-playlist picker (backlog item #3, 29 Nov 2026).
//
// Dialog listing the user's playlists + a "New playlist" form.
// Opens from the TrackRow overflow menu and from the Track page.
// - Mobile: bottom sheet; desktop: centred dialog (Emil Mobile
//   Native — sheets on phones, dialogs on desktop; 44px targets,
//   no horizontal overflow).
// - Rendered via createPortal into document.body: the TrackRow
//   caller mounts it inside <article class="track-row">, and the
//   row's `:active { transform: scale(0.99) }` press state would
//   otherwise become the containing block for the picker's
//   `position: fixed` overlay — the dialog jumps ~100px on every
//   press and the tap lands on the panel instead of the button
//   (caught by the e2e click + a raw-mouse repro, 29 Nov 2026).
//   A portal keeps the dialog viewport-anchored whatever the
//   caller is doing.
// - A playlist that already has the track shows "Already in this
//   playlist" and is disabled — tapping it again can never
//   duplicate the track (the lib also guards with 'already').
// - Esc / backdrop tap / Close button dismiss; focus moves into the
//   dialog on open and returns to the opener on close (same
//   contract as the admin ConfirmDialog).
//   The backdrop is a real <button> (S6848: no onClick on a plain
//   div) sitting behind the panel — clicks on the panel never reach
//   it, clicks anywhere else dismiss.
// - Every outcome toasts: added, already-in (defensive), create,
//   validation error inline + failed toast on a missing playlist.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useI18n } from '../lib/i18n.js'
import { useToast } from '../lib/toast.jsx'
import {
  getUserPlaylists,
  addTrackToPlaylist,
  createPlaylistWithTrack,
} from '../lib/userPlaylists.js'
import './add-to-playlist-picker.css'

export default function AddToPlaylistPicker({ track, open, onClose }) {
  const { t, tp } = useI18n()
  const showToast = useToast()
  const [playlists] = useState(() => getUserPlaylists())
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [showNew, setShowNew] = useState(false)
  const panelRef = useRef(null)
  const previousFocusRef = useRef(null)

  // Callers mount the picker only while it is open (see TrackRow /
  // Track), so the useState initialisers above already read fresh
  // data on every open — no setState-in-effect here. This effect
  // only owns focus + Esc, like the admin ConfirmDialog.
  useEffect(() => {
    if (!open) return undefined
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    // Focus into the panel: the first playlist button, or the
    // new-playlist name input when there is nothing to pick — or the
    // panel itself (tabIndex -1) when neither exists, so focus never
    // stays on <body> with no playlists (A-H2: the old code's
    // target?.focus() was a no-op in that state, and Tab then walked
    // out of the dialog).
    const target =
      panelRef.current?.querySelector('.atp-item') ||
      panelRef.current?.querySelector('input') ||
      panelRef.current
    target?.focus()

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose?.()
        return
      }
      // A-H2: trap Tab inside the dialog. The panel itself is
      // focusable (tabIndex -1) but is NOT a tab stop, so the cycle
      // runs over the panel's buttons/inputs only; focus on the panel
      // (or somehow outside it) tabs to the first/last item instead
      // of leaving the dialog.
      if (event.key !== 'Tab' || !panelRef.current) return
      const items = [...panelRef.current.querySelectorAll(
        'button:not([disabled]), input, select, textarea, [href], [tabindex]:not([tabindex="-1"])',
      )]
      if (items.length === 0) {
        event.preventDefault()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (!panelRef.current.contains(active) || active === panelRef.current) {
        event.preventDefault()
        const next = event.shiftKey ? last : first
        next.focus()
        return
      }
      if (event.shiftKey && active === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      previousFocusRef.current?.focus?.()
    }
  }, [open, onClose])

  if (!open || !track) return null

  const title = track.titleTa || track.titleEn || 'Untitled'

  function handleAdd(playlist) {
    const result = addTrackToPlaylist(playlist.id, track.id)
    if (result === 'added') {
      showToast?.(t('toast.playlistTrackAdded'))
      onClose?.()
    } else if (result === 'already') {
      showToast?.(t('toast.playlistTrackExists'))
      onClose?.()
    } else {
      showToast?.(t('toast.playlistFailed'))
    }
  }

  function handleCreate(e) {
    e.preventDefault()
    const result = createPlaylistWithTrack(name, track.id)
    if (result.error === 'nameRequired') { setError(t('playlists.nameRequired')); return }
    if (result.error === 'nameTooLong') { setError(t('playlists.nameTooLong')); return }
    if (result.error) { setError(t('toast.playlistFailed')); return }
    showToast?.(t('toast.playlistTrackAdded'))
    onClose?.()
  }

  return createPortal(
    <div className="atp-overlay">
      <button
        type="button"
        className="atp-backdrop"
        aria-label={t('common.cancel')}
        onClick={() => onClose?.()}
      />
      <div
        ref={panelRef}
        className="atp-panel"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={`${t('playlists.addToPlaylist')}: ${title}`}
      >
        <div className="atp-head">
          <h2 className="atp-title">{t('playlists.addToPlaylist')}</h2>
          <p className="atp-track">{title}</p>
        </div>

        {playlists.length === 0 ? (
          <p className="atp-hint">{t('playlists.createFirst')}</p>
        ) : (
          <>
            <p className="atp-label">{t('playlists.choosePlaylist')}</p>
            <ul className="atp-list">
              {playlists.map((p) => {
                const already = (p.trackIds || []).includes(String(track.id))
                const count = (p.trackIds || []).length
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="atp-item"
                      onClick={() => handleAdd(p)}
                      disabled={already}
                      aria-label={already ? `${p.title} — ${t('playlists.alreadyInPlaylist')}` : `${p.title} — ${tp('playlists.tracks', count)}`}
                    >
                      <span className="atp-item__name">{p.title}</span>
                      <span className="atp-item__meta">
                        {already ? t('playlists.alreadyInPlaylist') : tp('playlists.tracks', count)}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </>
        )}

        {!showNew ? (
          <button type="button" className="btn btn-ghost atp-new-btn" onClick={() => setShowNew(true)}>
            + {t('playlists.newPlaylist')}
          </button>
        ) : (
          <form className="atp-new" onSubmit={handleCreate}>
            <label className="sr-only" htmlFor="atp-new-name">{t('playlists.namePlaceholder')}</label>
            <input
              id="atp-new-name"
              className="input"
              type="text"
              value={name}
              onChange={(e) => { setName(e.target.value); setError('') }}
              placeholder={t('playlists.namePlaceholder')}
              maxLength={80}
              autoFocus
            />
            <button type="submit" className="btn btn-primary">{t('playlists.createAndAdd')}</button>
            <button type="button" className="btn btn-ghost" onClick={() => { setShowNew(false); setName(''); setError('') }}>{t('common.cancel')}</button>
            {error && <p role="alert" className="form-error">{error}</p>}
          </form>
        )}

        <button type="button" className="btn btn-ghost atp-close" onClick={() => onClose?.()}>
          {t('common.cancel')}
        </button>
      </div>
    </div>,
    document.body,
  )
}

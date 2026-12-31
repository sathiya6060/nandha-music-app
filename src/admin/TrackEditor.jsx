// Track editor — create (/admin/tracks/new) and edit (/admin/tracks/:id/edit).
// Includes hookStartSec / hookDurationSec (Discover hook clip timing).
//
// Admin redesign, Section 4: the same save logic as before, restructured
// as a 6-step form (Basics · Media · Lyrics · Story & credits ·
// Preview hook · Publish) with a sticky save bar, 10s localStorage
// draft autosave (never Supabase), inline validation, drag-and-drop
// media, and a hook waveform scrubber. One `form` state object —
// steps only change what is rendered.
//
// Upload-progress honesty: the save is one opaque call
// (saveTrackToSupabase, no progress API; supabase-js storage upload
// takes no AbortSignal), so there is NO determinate upload
// percentage anywhere here — only the honest `saving` busy state.
// Pending file selections can be removed before save; a failed save
// shows a Retry button.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { useTrack, useAlbums, useArtists } from '../lib/supabaseCatalog.js'
import { resolvePlayableUrl } from '../lib/signedAudio.js'
import {
  supabaseWritesEnabled,
  saveTrackToSupabase,
  adminErrorMessage,
  validateAudioFile,
  validateCoverFile,
  withTimeout,
  SAVE_TIMEOUT_MS,
} from '../lib/supabaseAdmin.js'
import { slugify } from '../lib/admin/adminDb.js'
import {
  getMergedTracks,
  logActivity,
} from '../lib/adminStore.js'
import { useAuth } from '../lib/auth.jsx'
import { useI18n } from '../lib/i18n.js'
import { useToast } from '../lib/toast.jsx'
import FallbackBanner from './FallbackBanner.jsx'
import ConfirmDialog from './components/ConfirmDialog.jsx'
import { useUnsavedGuard } from './hooks/useUnsavedGuard.jsx'
import { useCoverFile } from './lib/useEditorForm.js'
import EditorBasicsStep from './editor-sections/EditorBasicsStep.jsx'
import EditorMediaStep from './editor-sections/EditorMediaStep.jsx'
import EditorLyricsStep from './editor-sections/EditorLyricsStep.jsx'
import EditorStoryStep from './editor-sections/EditorStoryStep.jsx'
import EditorHookStep from './editor-sections/EditorHookStep.jsx'
import EditorPublishStep from './editor-sections/EditorPublishStep.jsx'
import {
  TRACK_EDITOR_STEPS,
  STEP_COUNT,
  validateStep,
  validateAllSteps,
  draftKey,
  serializeDraft,
  parseDraft,
  draftDiffers,
  formatDurationSec,
  computePeaks,
} from './lib/trackEditorSteps.js'
import {
  EMPTY_FORM,
  stepErrorMessage,
  readFileAsDataUrl,
  formFromTrack,
  buildTrackPayload,
  lyricsChanged,
} from './lib/trackEditorForm.js'
import './editor.css'


export default function TrackEditor() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user, isAdmin } = useAuth()
  const { t } = useI18n()
  const showToast = useToast()
  const isNew = !id || id === 'new'

  // Supabase read layer (B1) first — no static fallback (28 Nov 2026):
  // the form stays EMPTY_FORM until the DB row arrives (see the init
  // effect below), and the dropdowns are empty lists until then.
  const { data: sbTrack, isLoading: trackLoading, refetch: refetchTrack } = useTrack(isNew ? null : id)
  const { data: sbAlbums, isLoading: albumsLoading, refetch: refetchAlbums } = useAlbums()
  const { data: sbArtists, isLoading: artistsLoading, refetch: refetchArtists } = useArtists()
  const albums = sbAlbums ?? []
  const artists = sbArtists ?? []

  const localExisting = useMemo(() => {
    if (isNew) return null
    try {
      // Local admin overrides only (a track created/edited locally
      // that has not synced yet) — never the static catalog.
      return getMergedTracks([]).find((tr) => tr.id === id) || null
    } catch {
      return null
    }
  }, [id, isNew])
  const existing = sbTrack ?? localExisting

  const [form, setForm] = useState(EMPTY_FORM)
  const [initialForm, setInitialForm] = useState(EMPTY_FORM)
  const [step, setStep] = useState(0)
  const [audioFile, setAudioFile] = useState(null)
  const [audioMeta, setAudioMeta] = useState(null)
  const [audioObjectUrl, setAudioObjectUrl] = useState('')
  const [audioDurationSec, setAudioDurationSec] = useState(null)
  // Signed preview URL for the stored audio (minted on demand — the
  // raw private-bucket path can never play or decode in a browser).
  const [previewUrl, setPreviewUrl] = useState('')
  // Cover file + preview via the shared editor-form hook (useEditorForm)
  // — the same state Albums/Playlists/Artists use; validation stays here.
  const cover = useCoverFile()
  const [errors, setErrors] = useState({})
  const [warning, setWarning] = useState('')
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)
  // P1-3: true when the last save uploaded audio but the guest 5 s
  // preview clip could not be cut/stored (saved.previewClipOk ===
  // false). Shown as one small status line; nothing when it worked.
  const [previewClipFailed, setPreviewClipFailed] = useState(false)
  const [draftPrompt, setDraftPrompt] = useState(null)
  const [autosavedAt, setAutosavedAt] = useState(null)
  const [audioDragOver, setAudioDragOver] = useState(false)
  const [coverDragOver, setCoverDragOver] = useState(false)
  const [peaks, setPeaks] = useState(null)
  const [hookPlaying, setHookPlaying] = useState(false)
  // Only initialise the form once per track id — the Supabase row
  // arriving after a local-override init must not wipe typed input.
  // initializedRef records WHICH source the form came from: a
  // local-override init is upgraded to the DB row when it arrives,
  // but only while the user has not typed yet (form still pristine).
  // Initialising from stale placeholder lines used to leave the
  // editor showing 4 stale lines instead of the DB's 40 Tamil
  // lines — and a save then wrote the stale English lines as a
  // real lyrics row (28 Nov 2026).
  const initializedRef = useRef(null) // { id, fromDb } | null
  const initialFormRef = useRef(EMPTY_FORM)
  const audioFileRef = useRef(null)
  useEffect(() => { audioFileRef.current = audioFile }, [audioFile])
  const shownDraftRef = useRef(false)
  const pendingStatusRef = useRef(null)
  const formRef = useRef(null)
  const audioInputRef = useRef(null)
  const coverInputRef = useRef(null)
  const hookAudioRef = useRef(null)
  const hookTimerRef = useRef(null)
  const previewUrlRef = useRef({ url: '', at: 0 })
  // Review fix (10 Dec 2026, M4): a new track's slug is generated ONCE
  // per editor session (per title). slugify() falls back to
  // track-<time> for Tamil-only titles, so every Retry used to get a
  // fresh slug and insert another duplicate row.
  const newSlugRef = useRef(null) // { title, slug } | null
  const formRefLatest = useRef(form)
  useEffect(() => { formRefLatest.current = form }, [form])

  // Dirty = the form (or a pending file) differs from the last
  // saved / initialised state. Drives the guard, the dot, autosave.
  const dirty =
    JSON.stringify(form) !== JSON.stringify(initialForm) ||
    audioFile !== null ||
    cover.file !== null
  const draftId = isNew ? 'new' : id
  const { UnsavedGuard } = useUnsavedGuard(dirty, draftId, formRefLatest)

  const hasAudio = Boolean(audioFile || audioMeta || existing?.audio128 || existing?.audio320)
  // Playable audio: the newly chosen file, else the stored track URL.
  const audioSrc = audioObjectUrl || existing?.audio128 || existing?.audio320 || ''

  // Stored audio display — derived at RENDER time, never only from the
  // init effect: mapTrack never sets audioName/audioSize, so the
  // filename and duration must come from the stored row itself
  // (audio/<slug>.mp3 basename + duration_sec). The init effect still
  // seeds audioMeta/audioDurationSec, but the render never depends on
  // its timing — live-verify 28 Nov 2026: the Media tab was blank and
  // the Preview hook showed "Duration unknown" on Malaiyoram reopen.
  const storedAudioPath = existing?.audio128 || existing?.audio320 || ''
  const storedAudioName = storedAudioPath.split('/').filter(Boolean).pop()?.split('?')[0] || ''
  const storedDurationSec = Number(existing?.durationSec) > 0 ? Number(existing.durationSec) : null
  const displayAudioName = audioFile?.name || audioMeta?.name || storedAudioName
  const displayDurationSec = audioDurationSec ?? storedDurationSec
  // Playable preview: the newly chosen file (blob URL) or the signed
  // preview URL — never the raw private-bucket path.
  const playableAudioSrc = audioObjectUrl || previewUrl

  // Mint a signed preview URL for the stored audio (same helper the
  // player uses). Cached ~4 min (signed URLs live 5 min); a failed
  // mint returns '' and the preview simply stays unavailable — the
  // duration still shows from the stored row.
  const mintPreviewUrl = useCallback(async () => {
    if (!existing || !storedAudioPath) return ''
    const cached = previewUrlRef.current
    if (cached.url && Date.now() - cached.at < 4 * 60 * 1000) return cached.url
    try {
      const url = await resolvePlayableUrl(existing, '128')
      if (url) {
        previewUrlRef.current = { url, at: Date.now() }
        return url
      }
    } catch {
      // Mint failed (offline / expired session) — preview unavailable.
    }
    return ''
  }, [existing, storedAudioPath])

  const maybeOfferDraft = (baseForm) => {
    if (shownDraftRef.current) return
    try {
      const draft = parseDraft(localStorage.getItem(draftKey(draftId)))
      if (draft && draftDiffers(draft, baseForm)) {
        shownDraftRef.current = true
        setDraftPrompt(draft) // oxlint-disable-line react/set-state-in-effect -- offer draft read from localStorage (external system)        setDraftPrompt(draft)
      }
    } catch {
      // Storage unavailable — the editor still works, just no draft.
    }
  }

  useEffect(() => {
    if (!existing) return
    // While the DB row is still loading, do NOT initialise from a
    // local override — the DB row arrives a moment later, and its
    // lyrics are the source of truth. Initialising from stale lines
    // first is what left the editor showing 4 stale lines instead
    // of the DB's 40 (28 Nov 2026).
    if (trackLoading) return
    const fromDb = existing === sbTrack
    const prev = initializedRef.current
    if (prev && prev.id === existing.id) {
      // Already initialised for this id. Upgrade a local-override
      // init to the DB row only while the user has not typed yet
      // (form still equals the values we initialised from) — typed
      // input is never wiped.
      if (prev.fromDb || !fromDb) return
      if (JSON.stringify(formRefLatest.current) !== JSON.stringify(initialFormRef.current)) return
    }
    initializedRef.current = { id: existing.id, fromDb }
    const next = formFromTrack(existing)
    setForm(next) // oxlint-disable-line react/set-state-in-effect -- sync form from external DB row once it loads    setForm(next)
    setInitialForm(next)
    initialFormRef.current = next
    if (existing.audioName) {
      setAudioMeta({ name: existing.audioName, size: existing.audioSize || 0 }) // oxlint-disable-line react/set-state-in-effect -- sync from external DB row
    } else if (!audioFileRef.current && (existing.audio128 || existing.audio320)) {
      // FIX 4: stored audio (DB storage paths) — show the stored
      // file on reopen so the Media tab does not look empty.
      // Name only; the stored row carries no file size.
      const storedPath = existing.audio128 || existing.audio320
      setAudioMeta({ name: storedPath.split('/').pop().split('?')[0], size: 0 })
    }
    // FIX 4: the stored row's duration drives the Preview hook
    // waveform — without it the tab shows "Duration unknown".
    if (!audioFileRef.current && existing.durationSec) {
      setAudioDurationSec(existing.durationSec)
    }
    if (existing.cover) cover.setPreview(existing.cover)
    maybeOfferDraft(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing, trackLoading])

  // New tracks have no `existing` row, so the draft check runs here.
  useEffect(() => {
    if (isNew) maybeOfferDraft(EMPTY_FORM) // oxlint-disable-line react/set-state-in-effect -- offer draft from localStorage
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNew])

  // Autosave draft to localStorage every 10s while dirty.
  // Form fields only — never files, never Supabase.
  useEffect(() => {
    if (!dirty) return undefined
    const timer = setInterval(() => {
      try {
        localStorage.setItem(draftKey(draftId), serializeDraft(formRefLatest.current))
        setAutosavedAt(Date.now())
      } catch {
        // Storage full / blocked — saving to Supabase still works.
      }
    }, 10000)
    return () => clearInterval(timer)
  }, [dirty, draftId])

  // Revoke object-URL previews on unmount / change.
  useEffect(() => {
    return () => {
      if (cover.preview && cover.preview.startsWith('blob:')) URL.revokeObjectURL(cover.preview)
    }
  }, [cover.preview])
  useEffect(() => {
    return () => {
      if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl)
    }
  }, [audioObjectUrl])
  useEffect(() => {
    return () => {
      if (hookTimerRef.current) clearTimeout(hookTimerRef.current)
    }
  }, [])

  // Audio duration auto-read (display only — the save path already
  // derives duration via the existing flow in supabaseAdmin.js).
  // ONLY for a newly picked file: for stored audio the DB duration_sec
  // is authoritative, and loading the raw private-bucket path into an
  // Audio element errors in a real browser — the old effect then
  // clobbered the stored duration with null ("Duration unknown").
  useEffect(() => {
    if (!audioObjectUrl) return undefined
    let cancelled = false
    const audio = new Audio()
    const timer = setTimeout(() => {
      if (!cancelled) setAudioDurationSec(null)
    }, 8000)
    audio.onloadedmetadata = () => {
      clearTimeout(timer)
      if (!cancelled) {
        setAudioDurationSec(
          Number.isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.duration) : null,
        )
      }
    }
    audio.onerror = () => {
      clearTimeout(timer)
      if (!cancelled) setAudioDurationSec(null)
    }
    audio.src = audioObjectUrl
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [audioObjectUrl])

  // Waveform: decode the audio when the hook step is shown. Any
  // failure (no AudioContext, undecodable file, fetch blocked) falls
  // back to the duration bar — never a broken step. Decodes the
  // PLAYABLE url (blob for a picked file, signed URL for stored
  // audio) — the raw storage path can never be fetched.
  useEffect(() => {
    if (step !== 4 || !playableAudioSrc) {
      return undefined
    }
    let cancelled = false
    const decode = async () => {
      try {
        const buffer = audioFile
          ? await audioFile.arrayBuffer()
          : await (await fetch(playableAudioSrc)).arrayBuffer()
        const AudioCtx = window.AudioContext || window.webkitAudioContext
        if (!AudioCtx) return
        const ctx = new AudioCtx()
        try {
          const decoded = await ctx.decodeAudioData(buffer)
          if (!cancelled) setPeaks(computePeaks(decoded.getChannelData(0), 64))
        } finally {
          if (typeof ctx.close === 'function') void ctx.close()
        }
      } catch {
        if (!cancelled) setPeaks(null)
      }
    }
    void decode()
    return () => {
      cancelled = true
    }
  }, [step, playableAudioSrc, audioFile])

  // Mint the signed preview URL when the Preview hook step opens, so
  // the waveform can decode and Play Preview has a playable src.
  // (playHook mints on demand too, if this has not run yet.)
  useEffect(() => {
    if (step !== 4 || audioFile) return undefined
    let cancelled = false
    void mintPreviewUrl().then((url) => {
      if (!cancelled && url) setPreviewUrl(url)
    })
    return () => {
      cancelled = true
    }
  }, [step, audioFile, mintPreviewUrl])

  const set = (key, value) => {
    setForm((f) => ({ ...f, [key]: value }))
    setErrors((e) => ({ ...e, [key]: undefined }))
  }

  const onArtistChange = (artistId) => {
    const artist = artists.find((a) => a.id === artistId)
    setForm((f) => ({
      ...f,
      artistId,
      artist: artist ? artist.name || artist.nameEn || '' : f.artist,
    }))
  }

  const onAlbumChange = (albumId) => {
    const album = albums.find((a) => a.id === albumId)
    setForm((f) => ({
      ...f,
      albumId,
      album: album ? album.titleTa || album.titleEn || '' : f.album,
    }))
  }

  // Map an upload-validation error to a localised admin message.
  const validationMessage = (err, kind) => {
    if (err?.code === 'too-big') return t('admin.fileTooBig', { max: err.maxLabel || '25 MB' })
    return t(kind === 'audio' ? 'admin.audioInvalid' : 'admin.coverInvalid')
  }

  const acceptAudioFile = (file) => {
    if (!file) return
    try {
      validateAudioFile(file)
    } catch (err) {
      setErrors((e) => ({ ...e, audio: validationMessage(err, 'audio') }))
      return
    }
    setErrors((e) => ({ ...e, audio: undefined }))
    if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl)
    setAudioObjectUrl(URL.createObjectURL(file))
    setAudioFile(file)
    setAudioMeta({ name: file.name, size: file.size, type: file.type })
  }

  const acceptCoverFile = (file) => {
    if (!file) return
    try {
      validateCoverFile(file)
    } catch (err) {
      setErrors((e) => ({ ...e, cover: validationMessage(err, 'cover') }))
      return
    }
    setErrors((e) => ({ ...e, cover: undefined }))
    cover.setFile(file)
  }

  const onAudioChange = (e) => {
    acceptAudioFile(e.target.files?.[0])
    e.target.value = ''
  }

  const onCoverChange = (e) => {
    acceptCoverFile(e.target.files?.[0])
    e.target.value = ''
  }

  const removeAudioFile = () => {
    if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl)
    setAudioObjectUrl('')
    setAudioFile(null)
    // Back to the stored track: duration from the stored row (the
    // render-time fallback shows it too; this keeps step validation
    // honest as well).
    setAudioDurationSec(Number(existing?.durationSec) > 0 ? Number(existing.durationSec) : null)
    setAudioMeta(
      existing?.audioName ? { name: existing.audioName, size: existing.audioSize || 0 } : null,
    )
    setErrors((e) => ({ ...e, audio: undefined }))
  }

  const removeCoverFile = () => {
    if (cover.preview && cover.preview.startsWith('blob:')) URL.revokeObjectURL(cover.preview)
    cover.reset()
    cover.setPreview(existing?.cover || '')
    setErrors((e) => ({ ...e, cover: undefined }))
  }

  const dropFile = (e, accept) => {
    e.preventDefault()
    accept(e.dataTransfer?.files?.[0])
  }

  // Hook preview: plays ONLY the hook range, never the full track.
  const stopHook = () => {
    if (hookTimerRef.current) {
      clearTimeout(hookTimerRef.current)
      hookTimerRef.current = null
    }
    hookAudioRef.current?.pause()
    setHookPlaying(false)
  }

  const playHook = async () => {
    const el = hookAudioRef.current
    if (!el || !audioSrc) return
    const start = Math.max(0, Number(form.hookStartSec) || 0)
    const duration = Math.max(1, Number(form.hookDurationSec) || 30)
    stopHook()
    // Point the element at a playable URL: the newly picked file, the
    // minted preview, or mint one now (the raw storage path never
    // plays). Set el.src directly — the state render may lag the
    // async mint. If no URL can be minted the preview stays stopped
    // instead of pretending to play.
    let src = playableAudioSrc
    if (!src) {
      src = await mintPreviewUrl()
      if (src) setPreviewUrl(src)
    }
    if (!src) return
    if (el.getAttribute('src') !== src) {
      el.src = src
      el.load()
    }
    try {
      el.currentTime = start
    } catch {
      // currentTime before metadata loads — the seek applies on load.
    }
    void el.play().catch(() => setHookPlaying(false))
    setHookPlaying(true)
    hookTimerRef.current = setTimeout(stopHook, duration * 1000)
  }

  const mapErrors = (coded) => {
    const mapped = {}
    for (const [key, code] of Object.entries(coded)) {
      mapped[key] = stepErrorMessage(code, t)
    }
    return mapped
  }

  const stepHasError = (index) => {
    const stepDef = TRACK_EDITOR_STEPS[index]
    if (!stepDef) return false
    return stepDef.fields.some((field) => errors[field])
  }

  const goToStep = (index) => {
    stopHook()
    setStep(Math.max(0, Math.min(STEP_COUNT - 1, index)))
  }

  const goNext = () => {
    const stepDef = TRACK_EDITOR_STEPS[step]
    const coded = validateStep(stepDef.id, form, { hasAudio, durationSec: displayDurationSec })
    if (Object.keys(coded).length > 0) {
      setErrors((e) => ({ ...e, ...mapErrors(coded) }))
      return
    }
    goToStep(step + 1)
  }

  const clearDraft = () => {
    try {
      localStorage.removeItem(draftKey(draftId))
    } catch {
      // Ignore — the draft is a convenience, not the save.
    }
  }

  const restoreDraft = () => {
    if (!draftPrompt) return
    setForm({ ...EMPTY_FORM, ...draftPrompt.form })
    setDraftPrompt(null)
  }

  const discardDraft = () => {
    clearDraft()
    setDraftPrompt(null)
  }

  const handleSave = async (e) => {
    if (e) e.preventDefault()
    setSaveError('')
    setWarning('')
    setPreviewClipFailed(false)
    // H3: defense in depth — RLS is the real gate.
    if (!isAdmin) {
      setSaveError(t('admin.notAdmin'))
      return
    }
    // The sticky bar sets this: Save draft -> 'draft', Publish ->
    // 'published'. A plain submit (Enter) keeps the form's status.
    const effectiveStatus = pendingStatusRef.current ?? form.status
    pendingStatusRef.current = null

    const coded = validateAllSteps(
      { ...form, status: effectiveStatus },
      { hasAudio, durationSec: displayDurationSec },
    )
    if (Object.keys(coded).length > 0) {
      const mapped = mapErrors(coded)
      setErrors(mapped)
      // Jump to the first step with a problem.
      const firstBad = TRACK_EDITOR_STEPS.findIndex((s) => s.fields.some((f) => mapped[f]))
      if (firstBad >= 0) goToStep(firstBad)
      return
    }

    setSaving(true)
    try {
      let coverDataUrl = existing?.cover || null
      if (cover.file) {
        try {
          coverDataUrl = await readFileAsDataUrl(cover.file)
        } catch {
          // M32: a cover that cannot be read must stop the save —
          // silently keeping the old cover lied about the new one.
          setSaveError(t('admin.coverReadFailed'))
          return
        }
      }

      const track = buildTrackPayload(form, existing, {
        isNew,
        effectiveStatus,
        coverDataUrl,
        audioFile,
      })
      if (isNew) {
        const titleKey = `${track.titleEn}\n${track.titleTa}`
        if (!newSlugRef.current || newSlugRef.current.title !== titleKey) {
          newSlugRef.current = { title: titleKey, slug: slugify(track.titleEn || track.titleTa) }
        }
        track.slug = newSlugRef.current.slug
      }
      // Review fix (10 Dec 2026, H2): lyrics are written only when the
      // lyrics fields changed — a metadata edit never rewrites (or,
      // after a failed lyrics read, deletes) the stored lyrics.
      const writeLyrics = lyricsChanged(form, initialFormRef.current)

      // Supabase write path (B1): audio -> private "audio" bucket,
      // cover -> "covers" bucket, row + lyrics -> tables. A failed
      // write shows a clear message and does NOT fall back to
      // localStorage (that would fake a success).
      if (supabaseWritesEnabled()) {
        try {
          // C6: the whole save (uploads + row + lyrics) has an
          // overall timeout — a stalled upload used to hang the form
          // on "Saving…" forever with no error.
          const saved = await withTimeout(
            saveTrackToSupabase(track, { audioFile, coverFile: cover.file, writeLyrics }),
            SAVE_TIMEOUT_MS,
            'Track save',
          )
          logActivity({
            actor: user?.email || 'Admin',
            action: isNew ? 'Created track' : 'Updated track',
            detail: saved.titleTa || saved.titleEn || saved.id,
          })
          // P1-3: the track saved; only the guest preview clip failed.
          if (saved.previewClipOk === false) setPreviewClipFailed(true)
          // H6: the toast is shown ONLY after the lyrics check —
          // one authoritative message, never success + lyrics-failure
          // together. M3: the track saved but the lyrics did not —
          // show the warning and STAY on the form (no navigation)
          // so the admin can retry the lyrics instead of believing
          // all is saved.
          if (saved.lyricsOk === false) {
            setWarning(t('admin.lyricsSaveFailed'))
            // Review fix (10 Dec 2026, M4): the row now EXISTS. A new
            // track switches to its edit page right away, so Retry
            // updates this row (lyrics still differ from the initial
            // form, so Retry rewrites them) instead of re-uploading
            // and inserting a duplicate. The init effect must not
            // reset the typed form when the DB row arrives.
            if (isNew) {
              setAudioFile(null)
              cover.clearFile()
              initializedRef.current = { id: saved.id, fromDb: true }
              navigate(`/admin/tracks/${saved.id}/edit`, { replace: true })
            }
            return
          }
          showToast(t('admin.editorSavedRow'))
          clearDraft()
          const savedForm = { ...form, status: effectiveStatus }
          setInitialForm(savedForm)
          initialFormRef.current = savedForm
          setAudioFile(null)
          cover.clearFile()
          if (isNew) {
            navigate(`/admin/tracks/${saved.id}/edit`, { replace: true })
          }
        } catch (err) {
          setSaveError(err?.code === 'timeout' ? t('admin.saveTimeout') : adminErrorMessage(err, t))
        }
        return
      }

      // Admin is Supabase-only (27 Nov 2026): no local/demo fallback.
      // Without the database connection the save fails loudly instead
      // of pretending to succeed in this browser.
      setSaveError(t('admin.dbNotConnected'))
    } finally {
      setSaving(false)
    }
  }

  if (!isNew && !existing) {
    if (trackLoading) {
      return (
        <div className="admin-page">
          <div className="admin-empty">
            <h2>{t('common.loading')}</h2>
          </div>
        </div>
      )
    }
    return (
      <div className="admin-page">
        <div className="admin-empty">
          <h2>{t('admin.trackNotFound')}</h2>
          <p>{id}</p>
          <Link to="/admin/tracks" className="admin-btn admin-btn-primary">
            {t('admin.backToTracks')}
          </Link>
        </div>
      </div>
    )
  }

  const fieldError = (key) =>
    errors[key] ? (
      <span className="admin-field-error" role="alert">
        {errors[key]}
      </span>
    ) : null

  const taLines = form.lyricsTa.split('\n').map((s) => s.trim()).filter(Boolean)
  const enLines = form.lyricsEn.split('\n').map((s) => s.trim()).filter(Boolean)
  const hookStart = Math.max(0, Number(form.hookStartSec) || 0)
  const hookDuration = Math.max(1, Number(form.hookDurationSec) || 30)
  const previewTitle = form.titleTa.trim() || form.titleEn.trim()
  const previewDuration = displayDurationSec ? formatDurationSec(displayDurationSec) : t('admin.editorUnknownDuration')

  const renderStep = () => {
    switch (step) {
      case 0:
        return (
          <EditorBasicsStep
            form={form}
            set={set}
            errors={errors}
            fieldError={fieldError}
            artists={artists}
            albums={albums}
            onArtistChange={onArtistChange}
            onAlbumChange={onAlbumChange}
            t={t}
          />
        )
      case 1:
        return (
          <EditorMediaStep
            t={t}
            fieldError={fieldError}
            audioDragOver={audioDragOver}
            setAudioDragOver={setAudioDragOver}
            coverDragOver={coverDragOver}
            setCoverDragOver={setCoverDragOver}
            audioInputRef={audioInputRef}
            coverInputRef={coverInputRef}
            onAudioChange={onAudioChange}
            onCoverChange={onCoverChange}
            dropFile={dropFile}
            acceptAudioFile={acceptAudioFile}
            acceptCoverFile={acceptCoverFile}
            displayAudioName={displayAudioName}
            audioMeta={audioMeta}
            displayDurationSec={displayDurationSec}
            audioFile={audioFile}
            removeAudioFile={removeAudioFile}
            previewClipFailed={previewClipFailed}
            cover={cover}
            removeCoverFile={removeCoverFile}
          />
        )
      case 2:
        return <EditorLyricsStep form={form} set={set} t={t} taLines={taLines} enLines={enLines} />
      case 3:
        return (
          <EditorStoryStep form={form} set={set} errors={errors} fieldError={fieldError} t={t} />
        )
      case 4:
        return (
          <EditorHookStep
            form={form}
            set={set}
            errors={errors}
            fieldError={fieldError}
            t={t}
            audioSrc={audioSrc}
            peaks={peaks}
            displayDurationSec={displayDurationSec}
            hookStart={hookStart}
            hookDuration={hookDuration}
            hookPlaying={hookPlaying}
            playHook={playHook}
            stopHook={stopHook}
            hookAudioRef={hookAudioRef}
            playableAudioSrc={playableAudioSrc}
          />
        )
      case 5:
        return (
          <EditorPublishStep
            form={form}
            set={set}
            fieldError={fieldError}
            t={t}
            cover={cover}
            previewTitle={previewTitle}
            previewDuration={previewDuration}
          />
        )
      default:
        return null
    }
  }

  const currentStepDef = TRACK_EDITOR_STEPS[step]

  return (
    <div className="admin-page track-editor">
      <div className="track-editor__head">
        <Link to="/admin/tracks" className="track-editor__back">
          ← {t('admin.backToTracks')}
        </Link>
        <div className="track-editor__head-text">
          <h1 className="admin-title">{isNew ? t('admin.newTrack') : t('admin.editTrack')}</h1>
          {!isNew && (
            <p className="admin-subtitle">{existing?.titleTa || existing?.titleEn || id}</p>
          )}
        </div>
      </div>

      {saveError && (
        <div className="admin-notice admin-notice-warn track-editor__save-error" role="alert" aria-live="polite">
          <span>{saveError}</span>
          <button
            type="button"
            className="track-editor__retry"
            onClick={() => formRef.current?.requestSubmit()}
            disabled={saving}
          >
            {t('admin.editorRetry')}
          </button>
        </div>
      )}
      {warning && <div className="admin-notice admin-notice-warn" role="status" aria-live="polite">{warning}</div>}
      {previewClipFailed && step !== 1 && (
        <p className="admin-field-hint track-editor__preview-clip-failed" role="status" aria-live="polite">
          {t('admin.editorPreviewClipFailed')}
        </p>
      )}

      <FallbackBanner
        loading={trackLoading || albumsLoading || artistsLoading}
        onRetry={() => {
          void refetchTrack()
          void refetchAlbums()
          void refetchArtists()
        }}
      />

      <form ref={formRef} className="admin-form" onSubmit={handleSave} noValidate>
        <UnsavedGuard />
        {draftPrompt && (
          <ConfirmDialog
            open
            title={t('admin.editorRestoreTitle')}
            body={t('admin.editorRestoreBody', {
              time: new Date(draftPrompt.savedAt).toLocaleString(),
            })}
            confirmLabel={t('admin.editorRestore')}
            cancelLabel={t('admin.editorDiscardDraft')}
            onConfirm={restoreDraft}
            onCancel={discardDraft}
          />
        )}

        <div className="track-editor__steps" role="tablist" aria-label={t('admin.editTrack')}>
          {TRACK_EDITOR_STEPS.map((s, i) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={i === step}
              aria-current={i === step ? 'step' : undefined}
              className={`track-editor__step${i === step ? ' track-editor__step--active' : ''}${i < step && !stepHasError(i) ? ' track-editor__step--done' : ''}${stepHasError(i) ? ' track-editor__step--error' : ''}`}
              onClick={() => goToStep(i)}
            >
              <span className="track-editor__step-num" aria-hidden="true">{i + 1}</span>
              {t(s.labelKey)}
            </button>
          ))}
        </div>
        <p className="track-editor__mobile-step" aria-live="polite">
          {t('admin.editorStepOf', { n: step + 1, name: t(currentStepDef.labelKey) })}
        </p>

        <div className="track-editor__step-panel">{renderStep()}</div>

        <div className="track-editor__step-nav">
          <button
            type="button"
            className="admin-btn admin-btn-ghost"
            onClick={() => goToStep(step - 1)}
            disabled={step === 0}
          >
            {t('admin.editorPrevious')}
          </button>
          {step < STEP_COUNT - 1 && (
            <button type="button" className="admin-btn admin-btn-primary" onClick={goNext}>
              {t('admin.editorNext')}
            </button>
          )}
        </div>

        <div className="track-editor__bar">
          {dirty && (
            <span className="track-editor__dirty">
              <span className="track-editor__dirty-dot" aria-hidden="true" />
              {t('admin.editorUnsaved')}
            </span>
          )}
          <button
            type="submit"
            className="admin-btn admin-btn-ghost track-editor__bar-btn"
            disabled={saving}
            onClick={() => {
              pendingStatusRef.current = 'draft'
            }}
          >
            {saving ? t('common.saving') : t('admin.editorSaveDraft')}
          </button>
          <button
            type="submit"
            className="admin-btn admin-btn-primary track-editor__bar-btn"
            disabled={saving}
            onClick={() => {
              pendingStatusRef.current = 'published'
            }}
          >
            {saving ? t('common.saving') : t('admin.editorPublish')}
          </button>
          <Link to="/admin/tracks" className="admin-btn admin-btn-ghost track-editor__bar-btn">
            {t('common.cancel')}
          </Link>
          {autosavedAt && (
            <span className="track-editor__autosaved">
              {t('admin.editorDraftAutosaved', { time: new Date(autosavedAt).toLocaleTimeString() })}
            </span>
          )}
        </div>
      </form>
    </div>
  )
}

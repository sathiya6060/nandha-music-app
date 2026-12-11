// Media step — audio + cover dropzones, file rows.
// Split from TrackEditor.jsx (item #11, 29 Nov 2026): verbatim JSX move.
import { formatBytes } from '../lib/trackEditorForm.js'
import { formatDurationSec } from '../lib/trackEditorSteps.js'

/**
 * @param {Object} props
 * @param {(key: string) => string} props.t translate
 * @param {(key: string) => React.ReactNode} props.fieldError error span for a field
 * @param {boolean} props.audioDragOver
 * @param {(value: boolean) => void} props.setAudioDragOver
 * @param {boolean} props.coverDragOver
 * @param {(value: boolean) => void} props.setCoverDragOver
 * @param {Object} props.audioInputRef
 * @param {Object} props.coverInputRef
 * @param {(e: Event) => void} props.onAudioChange
 * @param {(e: Event) => void} props.onCoverChange
 * @param {(e: Event, accept: (file: File) => void) => void} props.dropFile
 * @param {(file: File) => void} props.acceptAudioFile
 * @param {(file: File) => void} props.acceptCoverFile
 * @param {string} props.displayAudioName
 * @param {Object|null} props.audioMeta
 * @param {number|null} props.displayDurationSec
 * @param {File|null} props.audioFile
 * @param {() => void} props.removeAudioFile
 * @param {boolean} [props.previewClipFailed] P1-3: the last save could
 *   not create the guest 5 s preview clip — show one status line.
 * @param {{ file: File|null, preview: string }} props.cover shared cover hook
 * @param {() => void} props.removeCoverFile
 */
export default function EditorMediaStep({ t, fieldError, audioDragOver, setAudioDragOver, coverDragOver, setCoverDragOver, audioInputRef, coverInputRef, onAudioChange, onCoverChange, dropFile, acceptAudioFile, acceptCoverFile, displayAudioName, audioMeta, displayDurationSec, audioFile, removeAudioFile, previewClipFailed = false, cover, removeCoverFile }) {
  return (
  <>
    <div className="admin-field">
      <span id="audio-label">{t('admin.audioFile')}</span>
      <div
        className={`track-editor__dropzone${audioDragOver ? ' track-editor__dropzone--over' : ''}`}
        role="button"
        tabIndex={0}
        aria-labelledby="audio-label"
        onClick={() => audioInputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            audioInputRef.current?.click()
          }
        }}
        onDragOver={(e) => {
          e.preventDefault()
          setAudioDragOver(true)
        }}
        onDragLeave={() => setAudioDragOver(false)}
        onDrop={(e) => {
          setAudioDragOver(false)
          dropFile(e, acceptAudioFile)
        }}
      >
        <span className="track-editor__dropzone-text">{t('admin.editorDropAudio')}</span>
        <span className="track-editor__dropzone-hint">{t('admin.editorAudioHint')}</span>
        <span className="track-editor__dropzone-hint">{t('admin.editorBrowse')}</span>
      </div>
      <input name="editormediastep-input-1"
        ref={audioInputRef}
        type="file"
        accept=".mp3,.m4a,.wav,.ogg,.flac,audio/*"
        style={{ display: 'none' }}
        onChange={onAudioChange}
        aria-label={t('admin.audioFile')}
      />
      {fieldError('audio')}
      {displayAudioName ? (
        <div className="track-editor__file-row">
          <span className="track-editor__file-name">{displayAudioName}</span>
          {audioMeta?.size ? <span className="track-editor__file-meta">{formatBytes(audioMeta.size)}</span> : null}
          {displayDurationSec != null && (
            <span className="track-editor__file-meta">
              {t('admin.editorDuration', { duration: formatDurationSec(displayDurationSec) })}
            </span>
          )}
          {audioFile && (
            <button type="button" className="track-editor__remove" onClick={removeAudioFile}>
              {t('admin.editorRemoveFile')}
            </button>
          )}
        </div>
      ) : null}
      {previewClipFailed && (
        <p className="admin-field-hint track-editor__preview-clip-failed" role="status" aria-live="polite">
          {t('admin.editorPreviewClipFailed')}
        </p>
      )}
    </div>

    <div className="admin-field">
      <span id="cover-label">{t('admin.coverFile')}</span>
      <div className="track-editor__cover-wrap">
        {cover.preview ? (
          <img src={cover.preview} alt="" className="track-editor__cover-preview" />
        ) : (
          <div className="track-editor__cover-empty">{t('admin.editorNoCover')}</div>
        )}
        <div
          className={`track-editor__dropzone${coverDragOver ? ' track-editor__dropzone--over' : ''}`}
          role="button"
          tabIndex={0}
          aria-labelledby="cover-label"
          onClick={() => coverInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              coverInputRef.current?.click()
            }
          }}
          onDragOver={(e) => {
            e.preventDefault()
            setCoverDragOver(true)
          }}
          onDragLeave={() => setCoverDragOver(false)}
          onDrop={(e) => {
            setCoverDragOver(false)
            dropFile(e, acceptCoverFile)
          }}
        >
          <span className="track-editor__dropzone-text">{t('admin.editorDropCover')}</span>
          <span className="track-editor__dropzone-hint">{t('admin.editorCoverHint')}</span>
          <span className="track-editor__dropzone-hint">{t('admin.editorBrowse')}</span>
        </div>
      </div>
      <input name="editormediastep-input-2"
        ref={coverInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={onCoverChange}
        aria-label={t('admin.coverFile')}
      />
      {fieldError('cover')}
      {cover.file && (
        <div className="track-editor__file-row">
          <span className="track-editor__file-name">{cover.file.name}</span>
          <span className="track-editor__file-meta">{formatBytes(cover.file.size)}</span>
          <button type="button" className="track-editor__remove" onClick={removeCoverFile}>
            {t('admin.editorRemoveFile')}
          </button>
        </div>
      )}
    </div>
  </>
  )
}

// Publish step — status, scheduled publish, live preview card.
// Split from TrackEditor.jsx (item #11, 29 Nov 2026): verbatim JSX move.
import { STATUS_VALUES } from '../lib/trackEditorForm.js'
import { STATUS_LABEL_KEYS } from '../../lib/adminStore.js'

/**
 * @param {Object} props
 * @param {Object} props.form editor form state
 * @param {(key: string, value: unknown) => void} props.set set one field (clears its error)
 * @param {(key: string) => React.ReactNode} props.fieldError error span for a field
 * @param {(key: string) => string} props.t translate
 * @param {{ file: File|null, preview: string }} props.cover shared cover hook
 * @param {string} props.previewTitle
 * @param {string} props.previewDuration
 */
export default function EditorPublishStep({ form, set, fieldError, t, cover, previewTitle, previewDuration }) {
  return (
  <>
    <div className="admin-form-grid">
      <label className="admin-field">
        <span>{t('admin.status')}</span>
        <select name="editorpublishstep-select-1" className="admin-input" value={form.status} onChange={(e) => set('status', e.target.value)}>
          {STATUS_VALUES.map((s) => (
            <option key={s} value={s}>{t(STATUS_LABEL_KEYS[s])}</option>
          ))}
        </select>
      </label>
      <label className="admin-field">
        <span>{t('admin.scheduledPublish')}</span>
        <input name="editorpublishstep-input-2"
          type="datetime-local"
          className="admin-input"
          value={form.scheduledAt || ''}
          onChange={(e) => set('scheduledAt', e.target.value)}
          disabled={form.status !== 'scheduled'}
        />
        {form.status === 'scheduled' && (
          <span className="admin-field-hint">{t('admin.scheduledNoAutoPublish')}</span>
        )}
      </label>
    </div>
    {fieldError('audio')}
    <div>
      <h3 className="admin-field-label">{t('admin.editorPreviewTitle')}</h3>
      <div className="track-editor__preview-card">
        {cover.preview ? (
          <img src={cover.preview} alt="" className="track-editor__preview-cover" />
        ) : (
          <div className="track-editor__preview-cover track-editor__preview-cover--empty" aria-hidden="true">
            N
          </div>
        )}
        <div className="track-editor__preview-text">
          <div className="track-editor__preview-title">
            {previewTitle || '—'}
          </div>
          {form.titleTa.trim() && form.titleEn.trim() && (
            <div className="track-editor__preview-sub">{form.titleEn.trim()}</div>
          )}
          <div className="track-editor__preview-sub">
            {form.artist.trim()}
            {form.album.trim() ? ` · ${form.album.trim()}` : ''}
            {` · ${previewDuration}`}
          </div>
          <span className="track-editor__chip">{t(STATUS_LABEL_KEYS[form.status])}</span>
        </div>
      </div>
    </div>
  </>
  )
}

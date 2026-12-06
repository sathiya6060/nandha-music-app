// Story & credits step — lyricist, composer, featured artists, description, story.
// Split from TrackEditor.jsx (item #11, 29 Nov 2026): verbatim JSX move.
import { TEXT_MAX_LENGTH } from '../lib/trackEditorSteps.js'
import { supabaseWritesEnabled } from '../../lib/supabaseAdmin.js'

/**
 * @param {Object} props
 * @param {Object} props.form editor form state
 * @param {(key: string, value: unknown) => void} props.set set one field (clears its error)
 * @param {Object} props.errors field -> message
 * @param {(key: string) => React.ReactNode} props.fieldError error span for a field
 * @param {(key: string) => string} props.t translate
 */
export default function EditorStoryStep({ form, set, errors, fieldError, t }) {
  return (
  <>
    <div className="admin-form-grid">
      <label className="admin-field">
        <span>{t('admin.lyricist')}</span>
        <input name="editorstorystep-input-1" className="admin-input" value={form.lyricist} onChange={(e) => set('lyricist', e.target.value)} />
      </label>
      <label className="admin-field">
        <span>{t('admin.composer')}</span>
        <input name="editorstorystep-input-2" className="admin-input" value={form.composer} onChange={(e) => set('composer', e.target.value)} />
      </label>
      <label className="admin-field">
        <span>{t('admin.featuredArtists')}</span>
        <input name="editorstorystep-input-3" className="admin-input" value={form.featuredArtists} onChange={(e) => set('featuredArtists', e.target.value)} />
        {supabaseWritesEnabled() && (
          <span className="admin-field-hint">{t('admin.featuredArtistsNotStored')}</span>
        )}
      </label>
    </div>
    <label className="admin-field">
      <span>{t('admin.description')}</span>
      <textarea name="editorstorystep-textarea-4"
        className="admin-input admin-textarea"
        rows={3}
        value={form.description}
        onChange={(e) => set('description', e.target.value)}
        aria-invalid={Boolean(errors.description)}
        maxLength={TEXT_MAX_LENGTH + 100}
      />
      {fieldError('description')}
      <span className={`track-editor__counter${form.description.length > TEXT_MAX_LENGTH ? ' track-editor__counter--over' : ''}`}>
        {form.description.length}/{TEXT_MAX_LENGTH}
      </span>
    </label>
    <label className="admin-field">
      <span>{t('admin.story')}</span>
      <textarea name="editorstorystep-textarea-5"
        className="admin-input admin-textarea"
        rows={3}
        value={form.story}
        onChange={(e) => set('story', e.target.value)}
        aria-invalid={Boolean(errors.story)}
        maxLength={TEXT_MAX_LENGTH + 100}
      />
      {fieldError('story')}
      <span className={`track-editor__counter${form.story.length > TEXT_MAX_LENGTH ? ' track-editor__counter--over' : ''}`}>
        {form.story.length}/{TEXT_MAX_LENGTH}
      </span>
    </label>
  </>
  )
}

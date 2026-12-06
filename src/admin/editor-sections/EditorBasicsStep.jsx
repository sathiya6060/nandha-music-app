// Basics step — titles, artist, album, genre, language, release date.
// Split from TrackEditor.jsx (item #11, 29 Nov 2026): verbatim JSX move.
import { GENRES } from '../lib/trackEditorForm.js'
import { TITLE_MAX_LENGTH } from '../lib/trackEditorSteps.js'
import { GENRE_LABEL_KEYS } from '../../lib/adminStore.js'

/**
 * @param {Object} props
 * @param {Object} props.form editor form state
 * @param {(key: string, value: unknown) => void} props.set set one field (clears its error)
 * @param {Object} props.errors field -> message
 * @param {(key: string) => React.ReactNode} props.fieldError error span for a field
 * @param {Array} props.artists
 * @param {Array} props.albums
 * @param {(artistId: string) => void} props.onArtistChange
 * @param {(albumId: string) => void} props.onAlbumChange
 * @param {(key: string) => string} props.t translate
 */
export default function EditorBasicsStep({ form, set, errors, fieldError, artists, albums, onArtistChange, onAlbumChange, t }) {
  return (
  <>
    <div className="admin-form-grid">
      <label className="admin-field">
        <span>{t('admin.titleTa')} *</span>
        <input name="editorbasicsstep-input-1"
          className="admin-input"
          value={form.titleTa}
          onChange={(e) => set('titleTa', e.target.value)}
          aria-required="true"
          aria-invalid={Boolean(errors.titleTa)}
          maxLength={TITLE_MAX_LENGTH + 20}
        />
        {fieldError('titleTa')}
        <span className={`track-editor__counter${form.titleTa.length > TITLE_MAX_LENGTH ? ' track-editor__counter--over' : ''}`}>
          {form.titleTa.length}/{TITLE_MAX_LENGTH}
        </span>
      </label>
      <label className="admin-field">
        <span>{t('admin.titleEn')}</span>
        <input name="editorbasicsstep-input-2"
          className="admin-input"
          value={form.titleEn}
          onChange={(e) => set('titleEn', e.target.value)}
          aria-invalid={Boolean(errors.titleEn)}
          maxLength={TITLE_MAX_LENGTH + 20}
        />
        {fieldError('titleEn')}
        <span className={`track-editor__counter${form.titleEn.length > TITLE_MAX_LENGTH ? ' track-editor__counter--over' : ''}`}>
          {form.titleEn.length}/{TITLE_MAX_LENGTH}
        </span>
      </label>
      <label className="admin-field">
        <span>{t('admin.artist')} *</span>
        <select name="editorbasicsstep-select-3"
          className="admin-input"
          value={form.artistId}
          onChange={(e) => onArtistChange(e.target.value)}
          aria-required="true"
          aria-invalid={Boolean(errors.artist)}
        >
          <option value="">{t('admin.selectArtist')}</option>
          {artists.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name || a.nameEn || a.id}
            </option>
          ))}
        </select>
        <input name="editorbasicsstep-input-4"
          className="admin-input admin-input-inline"
          value={form.artist}
          onChange={(e) => set('artist', e.target.value)}
          placeholder={t('admin.artistDisplayName')}
          aria-label={t('admin.artistDisplayName')}
        />
        {fieldError('artist')}
      </label>
      <label className="admin-field">
        <span>{t('admin.album')}</span>
        <select name="editorbasicsstep-select-5" className="admin-input" value={form.albumId} onChange={(e) => onAlbumChange(e.target.value)}>
          <option value="">{t('admin.noAlbum')}</option>
          {albums.map((a) => (
            <option key={a.id} value={a.id}>
              {a.titleTa || a.titleEn || a.id}
            </option>
          ))}
        </select>
      </label>
      <label className="admin-field">
        <span>{t('admin.genre')}</span>
        <select name="editorbasicsstep-select-6" className="admin-input" value={form.genre} onChange={(e) => set('genre', e.target.value)}>
          {GENRES.map((g) => (
            <option key={g} value={g}>{GENRE_LABEL_KEYS[g] ? t(GENRE_LABEL_KEYS[g]) : g}</option>
          ))}
        </select>
      </label>
      <label className="admin-field">
        <span>{t('admin.language')}</span>
        <select name="editorbasicsstep-select-7" className="admin-input" value={form.language} onChange={(e) => set('language', e.target.value)}>
          <option value="Tamil">Tamil</option>
          <option value="English">English</option>
          <option value="Instrumental">Instrumental</option>
        </select>
      </label>
      <label className="admin-field">
        <span>{t('admin.releaseDate')}</span>
        <input name="editorbasicsstep-input-8"
          type="date"
          className="admin-input"
          value={form.releaseDate || ''}
          onChange={(e) => set('releaseDate', e.target.value)}
        />
      </label>
    </div>
  </>
  )
}

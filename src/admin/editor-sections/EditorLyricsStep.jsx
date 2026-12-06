// Lyrics step — Tamil + English textareas with a live line preview.
// Split from TrackEditor.jsx (item #11, 29 Nov 2026): verbatim JSX move.
/**
 * @param {Object} props
 * @param {Object} props.form editor form state
 * @param {(key: string, value: unknown) => void} props.set set one field (clears its error)
 * @param {(key: string) => string} props.t translate
 * @param {string[]} props.taLines trimmed non-empty Tamil lines
 * @param {string[]} props.enLines trimmed non-empty English lines
 */
export default function EditorLyricsStep({ form, set, t, taLines, enLines }) {
  return (
  <div className="track-editor__lyrics-grid">
    <div className="track-editor__step-panel">
      <label className="admin-field">
        <span>{t('admin.lyricsTa')}</span>
        <textarea name="editorlyricsstep-textarea-1"
          className="admin-input admin-textarea"
          rows={10}
          value={form.lyricsTa}
          onChange={(e) => set('lyricsTa', e.target.value)}
        />
      </label>
      <label className="admin-field">
        <span>{t('admin.lyricsEn')}</span>
        <textarea name="editorlyricsstep-textarea-2"
          className="admin-input admin-textarea"
          rows={10}
          value={form.lyricsEn}
          onChange={(e) => set('lyricsEn', e.target.value)}
        />
      </label>
    </div>
    <div className="track-editor__lyrics-preview" aria-live="polite">
      <h3>{t('admin.editorLyricsPreview')}</h3>
      {taLines.length === 0 && enLines.length === 0 && (
        <p className="track-editor__lyrics-empty">{t('admin.editorNoLyrics')}</p>
      )}
      {taLines.length > 0 && (
        <>
          <h3>{t('admin.lyricsTa')}</h3>
          <ol className="track-editor__lyrics-lines">
            {taLines.map((line, i) => (
              <li key={`ta-${i}`}>{line}</li>
            ))}
          </ol>
        </>
      )}
      {enLines.length > 0 && (
        <>
          <h3>{t('admin.lyricsEn')}</h3>
          <ol className="track-editor__lyrics-lines">
            {enLines.map((line, i) => (
              <li key={`en-${i}`}>{line}</li>
            ))}
          </ol>
        </>
      )}
    </div>
  </div>
  )
}

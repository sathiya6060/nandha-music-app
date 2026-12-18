// Preview hook step — hook start/duration + waveform + hook-range player.
// Split from TrackEditor.jsx (item #11, 29 Nov 2026): verbatim JSX move.
import { formatDurationSec } from '../lib/trackEditorSteps.js'

/**
 * @param {Object} props
 * @param {Object} props.form editor form state
 * @param {(key: string, value: unknown) => void} props.set set one field (clears its error)
 * @param {Object} props.errors field -> message
 * @param {(key: string) => React.ReactNode} props.fieldError error span for a field
 * @param {(key: string) => string} props.t translate
 * @param {string} props.audioSrc stored/new audio src ('' when none)
 * @param {number[]|null} props.peaks decoded waveform peaks
 * @param {number|null} props.displayDurationSec
 * @param {number} props.hookStart
 * @param {number} props.hookDuration
 * @param {boolean} props.hookPlaying
 * @param {() => void} props.playHook
 * @param {() => void} props.stopHook
 * @param {Object} props.hookAudioRef
 * @param {string} props.playableAudioSrc blob or signed preview URL
 */
export default function EditorHookStep({ form, set, errors, fieldError, t, audioSrc, peaks, displayDurationSec, hookStart, hookDuration, hookPlaying, playHook, stopHook, hookAudioRef, playableAudioSrc }) {
  return (
  <>
    <div className="admin-form-grid">
      <label className="admin-field">
        <span>{t('admin.hookStart')}</span>
        <input name="editorhookstep-input-1"
          type="number"
          min="0"
          step="1"
          className="admin-input"
          value={form.hookStartSec}
          onChange={(e) => set('hookStartSec', e.target.value)}
          aria-invalid={Boolean(errors.hookStartSec)}
        />
        <span className="admin-field-hint">{t('admin.hookStartHint')}</span>
        {fieldError('hookStartSec')}
      </label>
      <label className="admin-field">
        <span>{t('admin.hookDuration')}</span>
        <input name="editorhookstep-input-2"
          type="number"
          min="1"
          step="1"
          className="admin-input"
          value={form.hookDurationSec}
          onChange={(e) => set('hookDurationSec', e.target.value)}
          aria-invalid={Boolean(errors.hookDurationSec)}
        />
        {fieldError('hookDurationSec')}
      </label>
    </div>
    <div className="track-editor__waveform">
      {audioSrc ? (
        peaks ? (
          <svg
            viewBox="0 0 640 96"
            preserveAspectRatio="none"
            role="img"
            aria-label={t('admin.editorHookRange', { start: hookStart, end: hookStart + hookDuration })}
          >
            {peaks.map((peak, i) => {
              const barWidth = 640 / peaks.length
              const height = Math.max(2, peak * 88)
              return (
                <rect
                  key={i}
                  x={i * barWidth + 1}
                  y={(96 - height) / 2}
                  width={Math.max(1, barWidth - 2)}
                  height={height}
                  rx="1"
                  fill="#64748B"
                />
              )
            })}
            {displayDurationSec ? (
              <line
                x1={(hookStart / displayDurationSec) * 640}
                y1="0"
                x2={(hookStart / displayDurationSec) * 640}
                y2="96"
                stroke="#F59E0B"
                strokeWidth="3"
              />
            ) : null}
          </svg>
        ) : (
          <div className="track-editor__waveform-bar" aria-hidden="true">
            {displayDurationSec ? (
              <div
                className="track-editor__waveform-fill"
                style={{
                  left: `${Math.min(100, (hookStart / displayDurationSec) * 100)}%`,
                  width: `${Math.min(100 - (hookStart / displayDurationSec) * 100, (hookDuration / displayDurationSec) * 100)}%`,
                }}
              />
            ) : null}
          </div>
        )
      ) : (
        <p className="track-editor__lyrics-empty">{t('admin.editorHookNoAudio')}</p>
      )}
      {audioSrc && (
        <div className="track-editor__waveform-marks" aria-hidden="true">
          <span>0:00</span>
          {displayDurationSec ? <span>{formatDurationSec(displayDurationSec / 2)}</span> : null}
          <span>{displayDurationSec ? formatDurationSec(displayDurationSec) : t('admin.editorUnknownDuration')}</span>
        </div>
      )}
      <div className="track-editor__hook-actions">
        <button
          type="button"
          className="admin-btn admin-btn-primary track-editor__bar-btn"
          onClick={hookPlaying ? stopHook : playHook}
          disabled={!audioSrc}
        >
          {hookPlaying ? t('admin.editorStopPreview') : t('admin.editorPlayPreview')}
        </button>
        {audioSrc && (
          <span className="track-editor__hook-range">
            {t('admin.editorHookRange', { start: hookStart, end: hookStart + hookDuration })}
          </span>
        )}
      </div>
      <audio ref={hookAudioRef} src={playableAudioSrc && ['https:', 'blob:'].includes(new URL(playableAudioSrc, 'https://nandhamusic.pages.dev').protocol) ? encodeURI(playableAudioSrc) : undefined} preload="metadata" />
    </div>
  </>
  )
}

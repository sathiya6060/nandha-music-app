import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../lib/i18n.js'
import { usePlayer } from '../player/usePlayer.js'
import { useTracks } from '../lib/supabaseCatalog.js'
import { useToast } from '../lib/toast.jsx'
import { setPageMeta, resetPageMeta } from '../lib/pageMeta.js'
import { DEFAULT_ALARM_TIME, isValidAlarmTime, loadAlarm, saveAlarm } from '../lib/streak.js'
import { SLEEP_OPTIONS_MINUTES, loadSleepDefault, saveSleepDefault } from '../lib/sleepTimer.js'
import { clearLocalData } from '../lib/localData.js'
import { buildDataExport, downloadDataExport } from '../lib/dataExport.js'
import { CONSENT_CHANGED_EVENT, clearConsent, getConsent } from '../lib/consent.js'
import { THEME_CHANGE_EVENT, getThemePreference, setThemePreference } from '../lib/themePreference.js'
import LanguageSwitcher from '../components/LanguageSwitcher.jsx'
import OfflineStorage from '../components/OfflineStorage.jsx'
import versionInfo from '../version.json'

// Item 7 (27 Nov 2026): the ONE settings surface — /settings is a
// separate route (deep-linkable, matches /profile), /profile holds
// only account actions and links here. No duplicate settings screens.
// Guests can use everything here: playback, language, notifications
// and privacy are all local to this device. There is no "coming
// later" text anywhere on this page — every control works now.
export default function Settings() {
  const { t } = useI18n()
  const player = usePlayer()
  const showToast = useToast()
  const { data: tracksData, isLoading: tracksLoading } = useTracks()
  const tracks = tracksData || []

  const [alarm, setAlarm] = useState(() => loadAlarm())
  const [alarmTime, setAlarmTime] = useState(alarm.time || DEFAULT_ALARM_TIME)
  const [alarmTrackId, setAlarmTrackId] = useState(alarm.trackId || '')
  const [notifState, setNotifState] = useState(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  )
  const [sleepDefault, setSleepDefault] = useState(() => loadSleepDefault())
  const [confirmClear, setConfirmClear] = useState(false)
  const [alarmMsg, setAlarmMsg] = useState('')
  const [exportMsg, setExportMsg] = useState('')
  const [exporting, setExporting] = useState(false)
  const [consent, setConsent] = useState(() => getConsent())
  const [themePreference, setThemePreferenceState] = useState(() => getThemePreference())

  useEffect(() => {
    setPageMeta({ title: t('nav.settings') })
    return resetPageMeta
  }, [t])

  // The consent choice can also change in another tab; keep this
  // row in sync (clearConsent dispatches the same event the banner
  // listens for, so the banner re-appears without a reload).
  useEffect(() => {
    const onChange = () => setConsent(getConsent())
    window.addEventListener(CONSENT_CHANGED_EVENT, onChange)
    return () => window.removeEventListener(CONSENT_CHANGED_EVENT, onChange)
  }, [])

  useEffect(() => {
    const onChange = () => setThemePreferenceState(getThemePreference())
    window.addEventListener(THEME_CHANGE_EVENT, onChange)
    window.addEventListener('storage', onChange)
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, onChange)
      window.removeEventListener('storage', onChange)
    }
  }, [])

  function consentLabel() {
    if (!consent) return t('settings.cookieNotSet')
    const choice = t(consent.choice === 'accepted' ? 'settings.cookieAccepted' : 'settings.cookieDeclined')
    if (!consent.timestamp) return choice
    return `${choice} · ${new Date(consent.timestamp).toLocaleDateString()}`
  }

  async function onExportData() {
    if (exporting) return
    setExporting(true)
    setExportMsg('')
    try {
      const data = await buildDataExport()
      setExportMsg(downloadDataExport(data) ? t('settings.exportDone') : t('settings.exportFailed'))
    } catch {
      setExportMsg(t('settings.exportFailed'))
    } finally {
      setExporting(false)
    }
  }
  // The alarm time/song can also change on Home (no — Home only reads
  // it now) or in another tab; keep this form in sync.
  useEffect(() => {
    const onChange = () => {
      const next = loadAlarm()
      setAlarm(next)
      setAlarmTime(next.time || DEFAULT_ALARM_TIME)
      setAlarmTrackId(next.trackId || '')
    }
    window.addEventListener('nandha-alarm-changed', onChange)
    return () => window.removeEventListener('nandha-alarm-changed', onChange)
  }, [])

  const devotionalTracks = (tracks || [])
    .filter((tr) => tr.genre === 'Devotional' && tr.status === 'published')
    .slice(0, 12)

  function saveAartiAlarm(e) {
    e.preventDefault()
    // H12: an empty/invalid time used to save as a midnight alarm —
    // validate first and refuse to save.
    if (!isValidAlarmTime(alarmTime)) {
      setAlarmMsg(t('streak.alarmInvalid'))
      return
    }
    const next = { time: alarmTime, trackId: alarmTrackId || null }
    if (!saveAlarm(next)) {
      setAlarmMsg(t('streak.alarmInvalid'))
      return
    }
    setAlarm(next)
    setAlarmMsg(t('streak.alarmSaved'))
    showToast?.(t('streak.alarmSaved'))
  }

  async function enableNotifications() {
    if (typeof Notification === 'undefined') return
    const result = await Notification.requestPermission()
    setNotifState(result)
  }

  function onSleepDefaultChange(e) {
    const raw = e.target.value
    const next = raw === 'end' ? 'end' : raw === 'off' ? 'off' : Number(raw)
    saveSleepDefault(next)
    setSleepDefault(next)
  }

  return (
    <div className="settings-page">
      <div className="page-head">
        <h1 className="page-head__title">{t('settings.title')}</h1>
        <p className="page-head__sub">{t('settings.profileLink')}</p>
      </div>

      <section className="settings-section" aria-label={t('settings.appearance')}>
        <h2>{t('settings.appearance')}</h2>
        <p className="settings-hint">{t('settings.themeHint')}</p>
        <div className="settings-row settings-row--appearance">
          <div className="settings-row__label">
            <span>{t('settings.theme')}</span>
          </div>
          <div className="settings-seg" role="group" aria-label={t('settings.theme')}>
            {['system', 'light', 'dark'].map((preference) => (
              <button
                key={preference}
                type="button"
                className={themePreference === preference ? 'is-active' : ''}
                aria-pressed={themePreference === preference}
                onClick={() => {
                  if (setThemePreference(preference)) setThemePreferenceState(preference)
                }}
              >
                {t(`settings.theme${preference[0].toUpperCase()}${preference.slice(1)}`)}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="settings-section" aria-label={t('settings.playback')}>
        <h2>{t('settings.playback')}</h2>
        <div className="settings-row">
          <label className="settings-check">
            <input name="settings-input-1"
              type="checkbox"
              checked={Boolean(player?.radioOn)}
              onChange={() => player?.toggleRadio?.()}
            />
            <span>{t('settings.autoplay')}</span>
          </label>
        </div>
        <div className="settings-row">
          <div className="settings-row__label">
            <label htmlFor="sleep-default">{t('settings.sleepDefault')}</label>
          </div>
          <select
            id="sleep-default"
            className="input settings-select"
            value={String(sleepDefault)}
            onChange={onSleepDefaultChange}
          >
            <option value="off">{t('settings.sleepOff')}</option>
            {SLEEP_OPTIONS_MINUTES.map((min) => (
              <option key={min} value={String(min)}>{min} min</option>
            ))}
            <option value="end">{t('settings.sleepEndOfTrack')}</option>
          </select>
        </div>
      </section>

      <section className="settings-section" aria-label={t('settings.language')}>
        <h2>{t('settings.language')}</h2>
        <div className="settings-row">
          <div className="settings-row__label">
            <span>{t('settings.languageHint')}</span>
          </div>
          <LanguageSwitcher />
        </div>
      </section>

      {/* Item 19: offline downloads — storage used vs quota, downloads
          total, queued plays, remove-all. */}
      <section className="settings-section" aria-label={t('offline.storage')}>
        <h2>{t('offline.storage')}</h2>
        <OfflineStorage />
      </section>

      <section className="settings-section" aria-label={t('settings.notifications')}>
        <h2>{t('streak.aartiAlarm')}</h2>
        <p className="settings-hint" style={{ marginTop: 0 }}>{t('streak.alarmNote')}</p>
        <form onSubmit={saveAartiAlarm}>
          <div className="streak-hero__alarm-row">
            <div className="streak-hero__field">
              <label htmlFor="aarti-time">{t('streak.alarmTime')}</label>
              <input
                id="aarti-time"
                className="input"
                type="time"
                value={alarmTime}
                onChange={(e) => setAlarmTime(e.target.value)}
              />
            </div>
            <div className="streak-hero__field" style={{ flex: 1, minWidth: 180 }}>
              <label htmlFor="aarti-song">{t('streak.alarmSong')}</label>
              <select
                id="aarti-song"
                className="input"
                value={alarmTrackId}
                onChange={(e) => setAlarmTrackId(e.target.value)}
                disabled={tracksLoading || devotionalTracks.length === 0}
              >
                {tracksLoading ? (
                  <option value="">{t('common.loading')}</option>
                ) : devotionalTracks.length === 0 ? (
                  <option value="">{t('common.noResults')}</option>
                ) : (
                  <>
                    <option value="">{t('streak.alarmSong')}</option>
                    {devotionalTracks.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.titleTa || tr.titleEn} — {tr.artist}
                      </option>
                    ))}
                  </>
                )}
              </select>
            </div>
            <button type="submit" className="btn btn-primary">{t('common.save')}</button>
            {notifState === 'default' && (
              <button type="button" className="btn btn-ghost" onClick={enableNotifications}>
                {t('streak.enableNotifications')}
              </button>
            )}
          </div>
        </form>
        {alarmMsg && <p role="status" className="settings-hint">{alarmMsg}</p>}
      </section>

      <section className="settings-section" aria-label={t('settings.privacy')}>
        <h2>{t('settings.privacy')}</h2>
        <div className="settings-row">
          <div className="settings-row__label">
            <p className="settings-row__hint">{t('settings.exportHint')}</p>
            {exportMsg && <p className="settings-row__hint" role="status">{exportMsg}</p>}
          </div>
          <button type="button" className="btn btn-ghost" onClick={onExportData} disabled={exporting}>
            {exporting ? t('settings.exporting') : t('settings.exportData')}
          </button>
        </div>
        <div className="settings-row">
          <div className="settings-row__label">
            <p className="settings-row__hint">{t('settings.cookieChoicesHint')}</p>
            <p className="settings-row__hint">{consentLabel()}</p>
          </div>
          <button type="button" className="btn btn-ghost" onClick={() => clearConsent()}>
            {t('settings.changeChoices')}
          </button>
        </div>
        <div className="settings-row">
          <div className="settings-row__label">
            <p className="settings-row__hint">{t('settings.clearDataHint')}</p>
            {confirmClear && <p className="settings-row__hint" role="alert">{t('settings.clearConfirm')}</p>}
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              if (!confirmClear) { setConfirmClear(true); return }
              clearLocalData()
              // Reload so every screen re-reads defaults (and the
              // consent banner reappears — the choice was cleared too).
              window.location.reload()
            }}
          >
            {confirmClear ? t('settings.clearConfirm') : t('settings.clearData')}
          </button>
        </div>
      </section>

      <section className="settings-section" aria-label={t('settings.about')}>
        <h2>{t('settings.about')}</h2>
        <div className="settings-row">
          <div className="settings-row__label">
            <span>{t('settings.version')}</span>
          </div>
          <span className="settings-version" data-testid="app-version">
            <span>Version {versionInfo?.version || '—'}</span>
            <span className="settings-version__build">Build {versionInfo?.buildId || '—'}</span>
          </span>
        </div>
        <div className="settings-row">
          <div className="settings-row__label">
            <span>{t('settings.legal')}</span>
          </div>
          <div className="settings-links">
            <Link to="/privacy">{t('legal.privacy')}</Link>
            <Link to="/terms">{t('legal.terms')}</Link>
            <Link to="/cookies">{t('legal.cookies')}</Link>
            <Link to="/refund">{t('legal.refund')}</Link>
          </div>
        </div>
      </section>
    </div>
  )
}

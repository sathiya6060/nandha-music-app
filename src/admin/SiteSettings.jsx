// Site settings / EPK — bio, announcement, Artist Pick, press photos, contact,
// plus Song of the Day (admin override for catalog.js getSongOfTheDay).
//
// Admin redesign §8: the EXISTING settings are grouped into labelled
// sections. Branding shows the preview image + the brand colours
// read-only (brand colours are fixed — no editor). A search / share
// preview card shows title, description and preview image exactly as
// saved. One Save carries a diff summary ("N changes — fields") vs
// the loaded settings, in the button area and in the success toast.
// Migration 034 (10 Dec 2026): settings and the Song of the Day are
// GLOBAL — stored in public.site_settings through adminStore.js
// (useSiteSettings / saveSiteSettings, useSongOfDayOverride /
// saveSongOfDay). The "saved on this device only" copy is shown ONLY
// when the value really is device-only (Supabase unconfigured, or the
// server read failed); a server save failure is an honest error.
// Social links are NOT editable here: the sidebar links are
// hardcoded in AdminLayout (another agent's file) with no shared
// read path, so there is nothing for a settings field to read or write.
import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { REAL_TRACK_ID } from '../data/catalog.js'
import { useTracks, getSongOfTheDayFrom } from '../lib/supabaseCatalog.js'
import {
  getMergedTracks,
  loadSiteSettings,
  loadLocalSiteSettings,
  saveSiteSettings,
  useSiteSettings,
  SITE_SETTINGS_QUERY_KEY,
  saveSongOfDay,
  useSongOfDayOverride,
  SONG_OF_DAY_QUERY_KEY,
  logActivity,
  invalidateCaches,
} from '../lib/adminStore.js'
import { useAuth } from '../lib/auth.jsx'
import { useI18n } from '../lib/i18n.js'
import { useToast } from '../lib/toast.jsx'
import { SITE_URL } from '../lib/pageMeta.js'
import { kolkataDateKey } from '../lib/catalog/catalogMappers.js'
import { uploadCover } from '../lib/supabaseAdmin.js'
import { logAdminAction } from '../lib/auditLog.js'
import { changedFieldKeys } from './lib/analytics.js'
import { useToday } from './lib/useToday.js'
import ConfirmDialog from './components/ConfirmDialog.jsx'
import FallbackBanner from './FallbackBanner.jsx'
import './dashboard.css'
import { isAppMessage, adminErrorMessage } from '../lib/admin/adminErrors.js'

// Brand colours are fixed (user-provided 23 Nov 2026) — shown
// read-only in the Branding section, never edited here.
const BRAND_COLOURS = [
  { name: 'Amber Gold', hex: '#F59E0B' },
  { name: 'Charcoal Slate', hex: '#1E293B' },
  { name: 'Warm Sand', hex: '#FEF3C7' },
  { name: 'Steel Grey', hex: '#64748B' },
  { name: 'Pure White', hex: '#FFFFFF' },
]

const FIELD_LABEL_KEYS = {
  bioTa: 'admin.siteBioTa',
  bioEn: 'admin.siteBioEn',
  announcement: 'admin.announcement',
  artistPickTrackId: 'admin.artistPick',
  pressPhotos: 'admin.pressPhotos',
  contactEmail: 'admin.contactEmail',
  previewImage: 'admin.previewImage',
  turnstileEnabled: 'admin.turnstileEnabled',
}

export default function SiteSettings() {
  const { user, isAdmin } = useAuth()
  const { t, lang } = useI18n()
  const showToast = useToast()
  const queryClient = useQueryClient()
  // Supabase read layer (B1, all statuses for admin); local overrides
  // merge over the DB list — no static fallback (28 Nov 2026). Site
  // settings are read from public.site_settings (migration 034).
  const { data: sbTracks, isLoading: tracksLoading, refetch: refetchTracks } = useTracks({ publishedOnly: false })
  const adminTracks = useMemo(
    () => getMergedTracks(sbTracks ?? []).filter((tr) => tr.status !== 'deleted'),
    [sbTracks],
  )
  const settingsQuery = useSiteSettings()
  const settingsLoading = settingsQuery.isLoading
  const [form, setForm] = useState(() => loadSiteSettings())
  // Snapshot of the loaded settings — the diff summary compares
  // the live form against this, never against a re-read.
  const [savedForm, setSavedForm] = useState(() => loadSiteSettings())
  // Where the shown settings live: 'server' (global) or 'local'
  // (device-only fallback). Null until the read settles.
  const [settingsSource, setSettingsSource] = useState(null)
  const [saving, setSaving] = useState(false)
  // When the server read settles, show its value — unless the admin
  // already started editing (their edits are never overwritten).
  // State adjusted during render (React's "store info from previous
  // renders" pattern), not in an effect.
  const [settingsLoadedFrom, setSettingsLoadedFrom] = useState(null)
  if (settingsQuery.data && settingsQuery.data !== settingsLoadedFrom) {
    setSettingsLoadedFrom(settingsQuery.data)
    setSettingsSource(settingsQuery.data.source)
    if (changedFieldKeys(savedForm, form).length === 0) {
      const { settings, source, hasRow } = settingsQuery.data
      setSavedForm(settings)
      // Nothing saved globally yet: offer this device's pre-034 values
      // as UNSAVED changes (the diff summary lists them), so one Save
      // publishes them — never silently dropped, never auto-published.
      setForm(source === 'server' && hasRow === false ? loadLocalSiteSettings() : settings)
    }
  }
  const [pressPhotoInput, setPressPhotoInput] = useState('')
  const [error, setError] = useState('')
  const [pressPhotoUploading, setPressPhotoUploading] = useState(false)
  const [pressPhotoError, setPressPhotoError] = useState('')
  const [pendingPhotoIndex, setPendingPhotoIndex] = useState(null)
  // Item 10 (29 Nov 2026) / migration 034: the Song of the Day
  // override comes from the global read (null = none -> automatic
  // pick), so the effective-pick memo below depends on data it
  // actually reads.
  const sotdQuery = useSongOfDayOverride()
  const sotdOverride = sotdQuery.data ? sotdQuery.data.override : null
  const sotdSource = sotdQuery.data ? sotdQuery.data.source : null
  const [sotdSaving, setSotdSaving] = useState(false)

  // Song of the Day pick: devotional tracks first; default Vaazhvinil Orumurayenum.
  const sotdOptions = useMemo(
    () =>
      [...adminTracks].sort(
        (a, b) => (a.genre === 'Devotional' ? 0 : 1) - (b.genre === 'Devotional' ? 0 : 1),
      ),
    [adminTracks],
  )
  // Date, computed from the state-held date (item 10, 29 Nov
  // 2026 — useToday keeps the render pure; see useToday.js).
  const today = useToday()
  const [sotdTrackId, setSotdTrackId] = useState(REAL_TRACK_ID)
  // Preselect today's global override once it loads (never over a
  // pick the admin already changed).
  const [sotdTouched, setSotdTouched] = useState(false)
  const [sotdLoadedFrom, setSotdLoadedFrom] = useState(null)
  if (sotdQuery.data && sotdQuery.data !== sotdLoadedFrom) {
    setSotdLoadedFrom(sotdQuery.data)
    const o = sotdQuery.data.override
    if (!sotdTouched && o && (o.date === kolkataDateKey(today) || o.date === today.toDateString()) && o.trackId) {
      setSotdTrackId(o.trackId)
    }
  }

  // Currently effective pick (override for today wins, else the automatic pick).
  const effectiveSotd = useMemo(() => getSongOfTheDayFrom(adminTracks, today, sotdOverride), [sotdOverride, adminTracks, today])
  // Date label for the state-held date (see useToday above).
  const todayLabel = today.toLocaleDateString(lang, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  // Review fix (10 Dec 2026, L2) / migration 034: the "this device
  // only" copy is shown ONLY when the value really is device-only
  // (source 'local': Supabase unconfigured or the server read
  // failed). Locale keys may not exist yet: English fallback.
  const tOr = (key, fallback, vars) => {
    const text = t(key, vars)
    return text && text !== key ? text : fallback
  }
  const localOnlyNote = tOr(
    'admin.settingsLocalOnlyNote',
    'These settings are saved on this device only — visitors on other devices will not see them.',
  )

  // Diff vs the loaded settings, for the summary near Save and in
  // the success toast. Field names come from the existing labels.
  const changedKeys = useMemo(() => changedFieldKeys(savedForm, form), [savedForm, form])
  const changedLabels = changedKeys.map((key) => t(FIELD_LABEL_KEYS[key] || key))
  const diffSummary =
    changedKeys.length > 0
      ? t('admin.changesSummary', { count: changedKeys.length, fields: changedLabels.join(', ') })
      : ''

  const onPressPhotoFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    // H7: upload the photo to the covers bucket and store the public
    // URL — a blob: URL "saved" to localStorage vanished on reload.
    // Typed-in URLs are still persisted as-is.
    setPressPhotoUploading(true)
    setPressPhotoError('')
    try {
      const url = await uploadCover(file, 'press-photo')
      setForm((f) => ({ ...f, pressPhotos: [...(f.pressPhotos || []), url] }))
    } catch (err) {
      setPressPhotoError(t('admin.pressPhotoUploadFailed', { detail: isAppMessage(err) ? err.message : '' }))
    } finally {
      setPressPhotoUploading(false)
      e.target.value = ''
    }
  }

  const addPressPhotoUrl = () => {
    const url = pressPhotoInput.trim()
    if (!url) return
    setForm((f) => ({ ...f, pressPhotos: [...(f.pressPhotos || []), url] }))
    setPressPhotoInput('')
  }

  const handleSave = async (e) => {
    e.preventDefault()
    // H3: defense in depth — RLS refuses non-admin writes server-side
    // (migration 034); the UI refuses them too.
    if (!isAdmin) {
      setError(t('admin.notAdmin'))
      return
    }
    setError('')
    setSaving(true)
    try {
      const { settings: saved, source } = await saveSiteSettings({
        bioTa: form.bioTa,
        bioEn: form.bioEn,
        announcement: form.announcement,
        artistPickTrackId: form.artistPickTrackId,
        pressPhotos: form.pressPhotos || [],
        contactEmail: form.contactEmail,
        previewImage: form.previewImage || '/assets/nandha-og.jpg',
        turnstileEnabled: form.turnstileEnabled === 0 ? 0 : 1,
      })
      setSavedForm(saved)
      setForm(saved)
      setSettingsSource(source)
      queryClient.setQueryData(SITE_SETTINGS_QUERY_KEY, { settings: saved, source })
      logActivity({ actor: user?.email || 'Admin', action: 'Updated site settings', detail: 'EPK / announcement / Artist Pick' })
      if (changedKeys.includes('turnstileEnabled')) {
        void logAdminAction('settings.update', 'settings', 'turnstileEnabled', {
          turnstileEnabled: saved.turnstileEnabled === 0 ? 0 : 1,
        })
      }
      await invalidateCaches()
      showToast(
        source === 'server'
          ? t('admin.settingsSaved', { summary: diffSummary })
          : tOr(
              'admin.settingsSavedLocal',
              `Saved on this device only (${diffSummary}) — visitors on other devices will not see these changes.`,
              { summary: diffSummary },
            ),
      )
    } catch (err) {
      // Honest failure: nothing was saved. No raw DB text in the UI.
      setError(adminErrorMessage(err, t))
    } finally {
      setSaving(false)
    }
  }

  const handleSaveSotd = async () => {
    // H3: defense in depth — only an admin may change the pick.
    if (!isAdmin) {
      setError(t('admin.notAdmin'))
      return
    }
    setError('')
    setSotdSaving(true)
    try {
      const { override, source } = await saveSongOfDay(sotdTrackId)
      queryClient.setQueryData(SONG_OF_DAY_QUERY_KEY, { override, source })
      logActivity({
        actor: user?.email || 'Admin',
        action: 'Set Song of the Day',
        detail: sotdTrackId,
      })
      await invalidateCaches()
      showToast(
        source === 'server'
          ? t('admin.songOfDaySaved')
          : tOr(
              'admin.songOfDaySavedLocal',
              'Saved on this device only — visitors on other devices still see the automatic Song of the Day.',
            ),
      )
    } catch (err) {
      setError(adminErrorMessage(err, t))
    } finally {
      setSotdSaving(false)
    }
  }

  const artistPick = adminTracks.find((tr) => tr.id === form.artistPickTrackId)
  const sotdTrack = adminTracks.find((tr) => tr.id === sotdTrackId)
  const seoDescription = form.bioEn || t('admin.seoDefaultDesc')
  const seoImage = form.previewImage || '/assets/nandha-og.jpg'

  return (
    <div className="admin-page">
      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">{t('admin.siteSettings')}</h1>
        </div>
      </div>

      {error && <div className="admin-notice admin-notice-warn" role="alert" aria-live="polite">{error}</div>}

      <FallbackBanner
        loading={tracksLoading}
        onRetry={() => void refetchTracks()}
      />

      <form className="admin-form" onSubmit={handleSave} noValidate>
        <section className="dash-section" aria-labelledby="admin-settings-branding">
          <h2 className="dash-section-title" id="admin-settings-branding">{t('admin.sectionBranding')}</h2>
          <p className="dash-section-note">{t('admin.brandColoursNote')}</p>
          <ul className="dash-swatches" aria-label={t('admin.brandColours')}>
            {BRAND_COLOURS.map((colour) => (
              <li key={colour.hex} className="dash-swatch">
                <span
                  className="dash-swatch-chip"
                  style={{ backgroundColor: colour.hex }}
                  aria-hidden="true"
                />
                <span>{colour.name} · {colour.hex}</span>
              </li>
            ))}
          </ul>
          <label className="admin-field">
            <span>{t('admin.previewImage')}</span>
            <select name="sitesettings-select-1" className="admin-input" value={form.previewImage || '/assets/nandha-og.jpg'} onChange={(e) => set('previewImage', e.target.value)}>
              <option value="/assets/nandha-og.jpg">Nandha Music — brand card (default)</option>
              <option value="/assets/vaazhvinil-cover.jpg">Vaazhvinil Orumurayenum — song cover</option>
              <option value="https://qldhyzgpxuzpsymongvf.supabase.co/storage/v1/object/public/covers/malaiyoram-veesiya-kaatre-cover-800.jpg">Malaiyoram Veesiya Kaatre — song cover</option>
              <option value="https://qldhyzgpxuzpsymongvf.supabase.co/storage/v1/object/public/covers/marakka-mudiyuma-cover-800.jpg">Marakka Mudiyuma — song cover</option>
            </select>
            <span className="admin-field-hint">{t('admin.previewImageHint')}</span>
            {form.previewImage && (
              <img src={form.previewImage} alt="" className="admin-thumb" style={{ marginTop: 8 }} />
            )}
          </label>
        </section>

        <section className="dash-section" aria-labelledby="admin-settings-bio">
          <h2 className="dash-section-title" id="admin-settings-bio">{t('admin.sectionBio')}</h2>
          <div className="admin-form-grid">
            <label className="admin-field">
              <span>{t('admin.siteBioTa')}</span>
              <textarea name="sitesettings-textarea-2" className="admin-input admin-textarea" rows={5} value={form.bioTa || ''} onChange={(e) => set('bioTa', e.target.value)} />
            </label>
            <label className="admin-field">
              <span>{t('admin.siteBioEn')}</span>
              <textarea name="sitesettings-textarea-3" className="admin-input admin-textarea" rows={5} value={form.bioEn || ''} onChange={(e) => set('bioEn', e.target.value)} />
            </label>
          </div>
        </section>

        <section className="dash-section" aria-labelledby="admin-settings-announcement">
          <h2 className="dash-section-title" id="admin-settings-announcement">{t('admin.sectionAnnouncement')}</h2>
          <label className="admin-field">
            <span>{t('admin.announcement')}</span>
            <input name="sitesettings-input-4" className="admin-input" value={form.announcement || ''} onChange={(e) => set('announcement', e.target.value)} />
          </label>
        </section>

        <section className="dash-section" aria-labelledby="admin-settings-artist-pick">
          <h2 className="dash-section-title" id="admin-settings-artist-pick">{t('admin.sectionArtistPick')}</h2>
          <label className="admin-field">
            <span>{t('admin.artistPick')}</span>
            <select name="sitesettings-select-5" className="admin-input" value={form.artistPickTrackId || ''} onChange={(e) => set('artistPickTrackId', e.target.value)}>
              <option value="">{t('common.none')}</option>
              {adminTracks.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  {tr.titleTa || tr.titleEn} — {tr.artist || ''}
                </option>
              ))}
            </select>
            {artistPick && (
              <span className="admin-field-hint">
                {artistPick.titleTa || artistPick.titleEn}
                {artistPick.artist ? ` — ${artistPick.artist}` : ''}
              </span>
            )}
          </label>
        </section>

        <section className="dash-section" aria-labelledby="admin-settings-press">
          <h2 className="dash-section-title" id="admin-settings-press">{t('admin.sectionPress')}</h2>
          <div className="admin-field">
            <span className="admin-field-label">{t('admin.pressPhotos')}</span>
            {(form.pressPhotos || []).length > 0 && (
              <ul className="admin-press-list">
                {(form.pressPhotos || []).map((url, i) => (
                  <li key={`${url}-${i}`} className="admin-press-item">
                    {url.startsWith('http') || url.startsWith('blob:') || url.startsWith('data:') ? (
                      <img src={new URL(url, SITE_URL).protocol === 'https:' ? encodeURI(url) : ''} alt="" className="admin-thumb" />
                    ) : null}
                    <span className="admin-press-url">{url}</span>
                    <button type="button" className="admin-btn admin-btn-small admin-btn-danger" onClick={() => setPendingPhotoIndex(i)}>
                      {t('common.remove')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="admin-inline-row">
              <input name="sitesettings-input-6"
                className="admin-input"
                value={pressPhotoInput}
                onChange={(e) => setPressPhotoInput(e.target.value)}
                placeholder={t('admin.pressPhotoUrl')}
                aria-label={t('admin.pressPhotoUrl')}
              />
              <button type="button" className="admin-btn" onClick={addPressPhotoUrl}>
                {t('admin.addPhotoUrl')}
              </button>
              <label className="admin-btn">
                {pressPhotoUploading ? t('admin.pressPhotoUploading') : t('admin.uploadFile')}
                <input name="sitesettings-input-7" type="file" accept="image/*" className="admin-file-hidden" onChange={onPressPhotoFile} disabled={pressPhotoUploading} />
              </label>
            </div>
            {pressPhotoError && <p className="admin-field-error" role="alert">{pressPhotoError}</p>}
          </div>
        </section>

        <section className="dash-section" aria-labelledby="admin-settings-contact">
          <h2 className="dash-section-title" id="admin-settings-contact">{t('admin.sectionContact')}</h2>
          <label className="admin-field">
            <span>{t('admin.contactEmail')}</span>
            <input name="sitesettings-input-8" type="email" className="admin-input" value={form.contactEmail || ''} onChange={(e) => set('contactEmail', e.target.value)} />
          </label>
        </section>

        <section className="dash-section" aria-labelledby="admin-settings-security">
          <h2 className="dash-section-title" id="admin-settings-security">Security check (Turnstile)</h2>
          <label className="admin-field">
            <span>
              <input
                name="sitesettings-turnstile"
                type="checkbox"
                checked={form.turnstileEnabled !== 0}
                onChange={(e) => set('turnstileEnabled', e.target.checked ? 1 : 0)}
              />{' '}
              Turnstile security check: 1 = active, 0 = deactivate (login / signup / forgot password)
            </span>
            <span className="admin-field-hint">
              1 (active) = ippo mari widget varum. 0 (deactivate) = app-la widget varadhu, captchaToken pogadhu.
            </span>
          </label>
          {form.turnstileEnabled === 0 && (
            <p className="admin-notice admin-notice-warn" role="alert">
              Full disable venum na Supabase side-um OFF pannanum: Supabase dashboard
              -&gt; Authentication -&gt; Attack Protection -&gt; CAPTCHA protection OFF.
              App mattum OFF panni Supabase ON-la irundha, login reject aagum
              (security check failed). Rendum OFF panna dhaan full disable.
            </p>
          )}
        </section>

        <section className="dash-section" aria-labelledby="admin-settings-seo">
          <h2 className="dash-section-title" id="admin-settings-seo">{t('admin.sectionSeo')}</h2>
          <h3 className="admin-field-label">{t('admin.seoSearchPreview')}</h3>
          <div className="dash-seo-search" aria-label={t('admin.seoSearchPreview')}>
            <div className="dash-seo-url">{SITE_URL.replace('https://', '')}</div>
            <div className="dash-seo-title">Nandha Music</div>
            <p className="dash-seo-desc">{seoDescription}</p>
          </div>
          <h3 className="admin-field-label">{t('admin.seoSharePreview')}</h3>
          <div className="dash-seo-card" aria-label={t('admin.seoSharePreview')}>
            <img src={seoImage} alt="" />
            <div className="dash-seo-card-body">
              <div className="dash-seo-url">{SITE_URL.replace('https://', '')}</div>
              <div className="dash-seo-title">Nandha Music</div>
              <p className="dash-seo-desc">{seoDescription}</p>
            </div>
          </div>
        </section>

        {settingsSource === 'local' && <p className="admin-muted">{localOnlyNote}</p>}
        {settingsSource === 'server' && <p className="admin-muted">{t('admin.settingsGlobalNote')}</p>}
        <div className="admin-form-actions">
          <p className="dash-diff" aria-live="polite">
            {changedKeys.length > 0 ? diffSummary : t('admin.noChanges')}
          </p>
          <button type="submit" className="admin-btn admin-btn-primary" disabled={changedKeys.length === 0 || settingsLoading || saving}>
            {t('admin.saveSettings')}
          </button>
        </div>
      </form>

      <section className="admin-panel" aria-labelledby="admin-sotd-title">
        <h2 className="admin-panel-title" id="admin-sotd-title">{t('home.songOfTheDay')}</h2>
        <p className="admin-muted">{todayLabel}</p>
        <p className="admin-muted">{t('admin.songOfDayHint')}</p>
        {sotdSource === 'local' && <p className="admin-muted">{localOnlyNote}</p>}
        {sotdSource === 'server' && <p className="admin-muted">{t('admin.settingsGlobalNote')}</p>}
        <label className="admin-field">
          <span>{t('home.songOfTheDay')}</span>
          <select name="sitesettings-select-9" className="admin-input" value={sotdTrackId} onChange={(e) => { setSotdTouched(true); setSotdTrackId(e.target.value) }}>
            {sotdOptions.map((tr) => (
              <option key={tr.id} value={tr.id}>
                {tr.titleTa || tr.titleEn} — {tr.artist || ''}
              </option>
            ))}
          </select>
        </label>
        {sotdTrack && (
          <p className="admin-field-hint">
            {sotdTrack.titleTa || sotdTrack.titleEn}
            {sotdTrack.artist ? ` — ${sotdTrack.artist}` : ''}
          </p>
        )}
        <div className="admin-form-actions">
          <button type="button" className="admin-btn admin-btn-primary" onClick={handleSaveSotd} disabled={sotdSaving || sotdQuery.isLoading}>
            {t('common.save')}
          </button>
        </div>
        {effectiveSotd && (
          <p className="admin-muted">
            {t('admin.songOfDayCurrent', {
              title: `${effectiveSotd.titleTa || effectiveSotd.titleEn}${effectiveSotd.artist ? ` — ${effectiveSotd.artist}` : ''}`,
            })}
          </p>
        )}
      </section>

      <ConfirmDialog
        open={pendingPhotoIndex !== null}
        title={t('admin.removePhotoTitle')}
        body={t('admin.confirmRemovePhoto')}
        confirmLabel={t('common.remove')}
        danger
        onCancel={() => setPendingPhotoIndex(null)}
        onConfirm={() => {
          const index = pendingPhotoIndex
          setPendingPhotoIndex(null)
          if (index !== null) {
            setForm((f) => ({ ...f, pressPhotos: (f.pressPhotos || []).filter((_, i) => i !== index) }))
          }
        }}
      />
    </div>
  )
}

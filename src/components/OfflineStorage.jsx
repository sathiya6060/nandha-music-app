import { useEffect, useState } from 'react'
import { useI18n } from '../lib/i18n.js'
import { formatBytes, storageUsagePercent, sumPinSizes } from '../lib/offline.js'
import { readPlayQueue } from '../lib/playSync.js'
import {
  clearAudioCache,
  getPinnedSizes,
  getPinnedTracks,
  getStorageEstimate,
} from '../lib/pwa.js'

/**
 * OfflineStorage — the storage meter (item 19).
 *
 * Shows device storage used vs quota (navigator.storage.estimate),
 * the pinned-downloads total, any plays still queued to sync, and a
 * remove-all action. The fragment renders inside the parent's
 * section (Library's pinned section, Settings' offline section), so
 * it carries no heading of its own. Per-track sizes + per-track
 * remove live on Library's pinned rows; this meter is the totals.
 */
export default function OfflineStorage() {
  const { t, tp } = useI18n()
  const [tracks, setTracks] = useState([])
  const [estimate, setEstimate] = useState({ supported: false, used: null, quota: null })
  const [queuedPlays, setQueuedPlays] = useState(0)
  const [confirmClear, setConfirmClear] = useState(false)
  const [clearedMsg, setClearedMsg] = useState('')

  useEffect(() => {
    let alive = true
    async function load() {
      try {
        const [pinned, sizes, est] = await Promise.all([
          getPinnedTracks(),
          getPinnedSizes(),
          getStorageEstimate(),
        ])
        if (!alive) return
        const sizeById = new Map(sizes.map((s) => [String(s.trackId), s.bytes]))
        setTracks(
          pinned.map((m) => ({
            trackId: m.trackId,
            title: m.title,
            bytes: sizeById.has(String(m.trackId))
              ? sizeById.get(String(m.trackId))
              : null,
          })),
        )
        setEstimate(est)
        setQueuedPlays(
          readPlayQueue().reduce((sum, e) => sum + (Number(e.count) || 0), 0),
        )
      } catch {
        /* the meter is best-effort — the page works without it */
      }
    }
    load().catch(() => {})
    window.addEventListener('nandha-pinned-changed', load)
    return () => {
      alive = false
      window.removeEventListener('nandha-pinned-changed', load)
    }
  }, [])

  const totalBytes = sumPinSizes(tracks)
  const percent = storageUsagePercent(estimate.used, estimate.quota)
  const downloadsLine = `${tp('playlists.tracks', tracks.length)} · ${formatBytes(totalBytes)}`

  async function handleClearAll() {
    if (!confirmClear) {
      setConfirmClear(true)
      return
    }
    const result = await clearAudioCache()
    if (result.ok) {
      setTracks([])
      setConfirmClear(false)
      setClearedMsg(t('offline.removedAll'))
    }
  }

  return (
    <div className="offline-storage">
      {estimate.supported && estimate.quota ? (
        <>
          <div
            className="storage-meter"
            role="img"
            aria-label={t('offline.storageUsed', {
              used: formatBytes(estimate.used),
              quota: formatBytes(estimate.quota),
            })}
          >
            <div
              className="storage-meter__fill"
              style={{ width: `${percent ?? 0}%` }}
            />
          </div>
          <p className="storage-meter__label">
            {t('offline.storageUsed', {
              used: formatBytes(estimate.used),
              quota: formatBytes(estimate.quota),
            })}
          </p>
        </>
      ) : estimate.supported ? (
        <p className="storage-meter__label">
          {formatBytes(estimate.used)} {t('offline.storageUnknown')}
        </p>
      ) : (
        <p className="storage-meter__label">{t('offline.storageUnknown')}</p>
      )}
      <p className="storage-meter__label">
        {downloadsLine}
        {queuedPlays > 0 && ` · ${tp('offline.queuedPlays', queuedPlays)}`}
      </p>
      {tracks.length > 0 && (
        <div className="offline-storage__actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={handleClearAll}
          >
            {confirmClear ? t('settings.clearConfirm') : t('offline.removeAll')}
          </button>
        </div>
      )}
      {clearedMsg && (
        <p role="status" className="storage-meter__label">
          {clearedMsg}
        </p>
      )}
    </div>
  )
}

// Royalties / plays CSV export per artist (item 17, 29 Nov 2026).
//
// Reads play_events (the `play_events: admin read` policy) inside a
// date range, aggregates with the pure helpers in
// src/lib/royalties.js, and downloads a CSV. The export is per
// track; the artist filter narrows it to one artist's tracks.
// Nothing here writes — it is a read + download page.
import { useEffect, useMemo, useState } from 'react'
import { useTracks } from '../lib/supabaseCatalog.js'
import { supabase } from '../lib/supabase.js'
import {
  aggregateRoyalties,
  toRoyaltiesCsv,
  defaultRoyaltyRange,
  royaltyQueryBounds,
  fetchAllPages,
} from '../lib/royalties.js'
import { useI18n } from '../lib/i18n.js'

export default function RoyaltiesAdmin() {
  const { t, lang } = useI18n()
  const { data: sbTracks } = useTracks({ publishedOnly: false })
  const [range, setRange] = useState(() => defaultRoyaltyRange())
  const [artistFilter, setArtistFilter] = useState('all')
  // null = not loaded / query failed; [] = loaded, no plays in range.
  const [playEvents, setPlayEvents] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!supabase) return undefined
    let cancelled = false
    // Review fix (10 Dec 2026, M6): local-midnight bounds (the same
    // local days aggregateRoyalties buckets by) and every page of
    // play_events, not just the first 1000 rows.
    const { fromIso, toIso } = royaltyQueryBounds(range)
    void fetchAllPages((from, to) =>
      supabase
        .from('play_events')
        .select('played_at, count, track_id')
        .gte('played_at', fromIso)
        .lte('played_at', toIso)
        .order('id', { ascending: true })
        .range(from, to),
    )
      .then(({ data, error: fetchError, truncated }) => {
        if (cancelled) return
        if (fetchError) {
          setError(t('admin.royaltiesFailed'))
          setPlayEvents([])
          return
        }
        if (truncated) {
          // PR #79 guard: never show a payout total from a partial read.
          setError(t('admin.royaltiesTooManyPlays'))
          setPlayEvents([])
          return
        }
        setError('')
        setPlayEvents(Array.isArray(data) ? data : [])
      })
    return () => {
      cancelled = true
    }
  }, [range, t])

  const tracksById = useMemo(() => {
    const map = new Map()
    for (const tr of sbTracks ?? []) {
      if (tr.dbId) {
        map.set(String(tr.dbId), {
          title: tr.titleTa || tr.titleEn || tr.id,
          artist: tr.artist || '',
          slug: tr.slug || '',
        })
      }
    }
    return map
  }, [sbTracks])

  const rows = useMemo(
    () => aggregateRoyalties(playEvents ?? [], tracksById, range),
    [playEvents, tracksById, range],
  )

  const artists = useMemo(() => {
    // S2871: sort with an explicit comparator — the default sort is
    // lexicographic on stringified values, and locale-aware order is
    // what an artist dropdown wants (Tamil + Latin names).
    const names = [...new Set(rows.map((r) => r.artist).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, lang),
    )
    return names
  }, [rows, lang])

  const filtered = useMemo(
    () => (artistFilter === 'all' ? rows : rows.filter((r) => r.artist === artistFilter)),
    [rows, artistFilter],
  )

  const totalPlays = filtered.reduce((sum, r) => sum + r.plays, 0)

  function downloadCsv() {
    const csv = toRoyaltiesCsv(filtered, range)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `nandha-music-royalties-${range.from}-to-${range.to}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="admin-page">
      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">{t('admin.royalties')}</h1>
          <p className="admin-subtitle">{t('admin.royaltiesHint')}</p>
          {/* Honest scope (10 Dec 2026): guest 5 s previews are not
              counted by design — say so instead of implying all plays. */}
          <p className="admin-muted" data-testid="royalties-count-note">{t('admin.royaltiesCountNote')}</p>
        </div>
      </div>

      {error && (
        <div className="admin-notice admin-notice-warn" role="alert" aria-live="polite">
          {error}
        </div>
      )}

      <div className="dash-users-toolbar" role="group" aria-label={t('admin.royalties')}>
        <label className="admin-search" htmlFor="royalties-from">
          <span className="admin-field-label">{t('admin.royaltiesFrom')}</span>
          <input
            id="royalties-from"
            type="date"
            className="admin-input"
            value={range.from}
            max={range.to}
            onChange={(e) => setRange((r) => ({ ...r, from: e.target.value || r.from }))}
          />
        </label>
        <label className="admin-search" htmlFor="royalties-to">
          <span className="admin-field-label">{t('admin.royaltiesTo')}</span>
          <input
            id="royalties-to"
            type="date"
            className="admin-input"
            value={range.to}
            min={range.from}
            onChange={(e) => setRange((r) => ({ ...r, to: e.target.value || r.to }))}
          />
        </label>
        <label className="admin-search" htmlFor="royalties-artist">
          <span className="admin-field-label">{t('admin.artist')}</span>
          <select
            id="royalties-artist"
            className="admin-input"
            value={artistFilter}
            onChange={(e) => setArtistFilter(e.target.value)}
          >
            <option value="all">{t('admin.allArtists')}</option>
            {artists.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="admin-btn"
          onClick={downloadCsv}
          disabled={playEvents === null || filtered.length === 0}
        >
          {t('admin.exportCsv')}
        </button>
      </div>

      {playEvents === null ? (
        <p className="admin-muted">{t('common.loading')}</p>
      ) : filtered.length === 0 ? (
        <p className="admin-muted">{t('admin.royaltiesEmpty')}</p>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">{t('admin.title')}</th>
                <th scope="col">{t('admin.artist')}</th>
                <th scope="col">{t('admin.plays')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row.trackId}>
                  <td>
                    <span className="admin-cell-main">{row.title}</span>
                    <span className="admin-cell-sub">{row.slug}</span>
                  </td>
                  <td>{row.artist || '—'}</td>
                  <td>{Number(row.plays).toLocaleString(lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="admin-muted" style={{ marginTop: 12 }}>
            {filtered.length} {t('admin.tracks')} · {totalPlays.toLocaleString(lang)} {t('admin.plays')} · {range.from} – {range.to}
          </p>
        </div>
      )}
    </div>
  )
}

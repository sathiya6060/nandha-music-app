import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useI18n } from '../lib/i18n.js'
import { getDaypart } from '../data/catalog.js'
import {
  useTracks,
  useAlbums,
  useArtists,
  getDaypartTracksFrom,
  getDailyMixFrom,
  getSongOfTheDayFrom,
} from '../lib/supabaseCatalog.js'
import { isReleased } from '../lib/catalog/catalogMappers.js'
import { useSiteSettings, useSongOfDayOverride } from '../lib/adminStore.js'
import { usePlayer } from '../player/usePlayer.js'
import {
  DEFAULT_ALARM_TIME,
  getStreak,
  isLampLit,
  loadAlarm,
  markDevotionalListen,
} from '../lib/streak.js'
import { shareOrDownloadStoryCard } from '../lib/shareCard.js'
import { buildMix, MIX_IDS } from '../lib/mixes.js'
import { getHiddenIds } from '../lib/hiddenTracks.js'
import { getLikedIds } from '../lib/trackUtils.js'
import { getFollowedArtistIds } from '../lib/libraryData.js'
import Section from '../components/Section.jsx'
import TrackCard from '../components/TrackCard.jsx'
import TrackRow from '../components/TrackRow.jsx'
import EmptyState, { Skeleton } from '../components/EmptyState.jsx'
import Icon from '../components/Icons.jsx'
import { DiscoverFeed } from './Discover.jsx'
import { setPageMeta, resetPageMeta } from '../lib/pageMeta.js'
import { prefetchPlayableUrl } from '../lib/signedAudio.js'

const EMPTY_LIST = []

function byReleaseDateDesc(a, b) {
  return String(b.releaseDate || '').localeCompare(String(a.releaseDate || ''))
}

function StreakHero() {
  const { t } = useI18n()
  const player = usePlayer()
  const [streak, setStreak] = useState(() => getStreak())
  // The alarm itself lives in /settings now (item 7) and fires from
  // the app shell (AartiAlarmWatcher) on every route. Home only shows
  // today's alarm time, kept in sync via the change event.
  const [alarm, setAlarm] = useState(() => loadAlarm())
  const markedRef = useRef('')

  useEffect(() => {
    function sync() { setStreak(getStreak()) }
    window.addEventListener('nandha-streak-changed', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('nandha-streak-changed', sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  useEffect(() => {
    const onAlarmChange = () => setAlarm(loadAlarm())
    window.addEventListener('nandha-alarm-changed', onAlarmChange)
    return () => window.removeEventListener('nandha-alarm-changed', onAlarmChange)
  }, [])

  // Mark a qualifying devotional listen: current track is Devotional and
  // 30s have played. Counts once per track per day (see streak.js).
  const currentTrack = player?.track ?? player?.current
  const currentTime = player?.currentTime || 0
  useEffect(() => {
    if (!currentTrack || currentTrack.genre !== 'Devotional') return
    if (currentTime < 30) return
    const key = `${currentTrack.id}-${new Date().toDateString()}`
    if (markedRef.current === key) return
    markedRef.current = key
    setStreak(markDevotionalListen())
  }, [currentTrack, currentTime])

  const lamp = isLampLit(streak)

  return (
    <section className="streak-hero" aria-label={t('streak.title')}>
      <div className="streak-hero__top">
        <span className="streak-hero__flame" aria-hidden="true">
          <Icon name="flame" size={36} />
        </span>
        <div>
          <p className="streak-hero__count">{streak.count === 0 ? t('streak.daysZero') : t('streak.days', { n: streak.count })}</p>
          <p className="streak-hero__hint">{t('streak.keepGoing')}</p>
          {lamp && (
            <span className="lamp-badge">
              <Icon name="flame" size={16} /> {t('streak.lampLit')}
            </span>
          )}
        </div>
      </div>
      {/* Item 7: the alarm form moved to /settings; Home only shows
          today's alarm time, with a link to change it. */}
      <p className="streak-hero__hint" style={{ margin: '8px 0 0' }}>
        {t('streak.todayAarti', { time: alarm.time || DEFAULT_ALARM_TIME })}
        {' · '}
        <Link className="streak-hero__settings-link" to="/settings">{t('nav.settings')}</Link>
      </p>
    </section>
  )
}

function SongOfTheDay({ tracksList }) {
  const { t } = useI18n()
  const player = usePlayer()
  const [shareState, setShareState] = useState('')
  const [busy, setBusy] = useState(false)
  // Migration 034: the admin's Song of the Day override is GLOBAL
  // (public.site_settings). null = no override (or not loaded yet) ->
  // the automatic pick.
  const sotdQuery = useSongOfDayOverride()
  const override = sotdQuery.data ? sotdQuery.data.override : null
  const song = useMemo(() => getSongOfTheDayFrom(tracksList, undefined, override), [tracksList, override])
  if (!song) return null

  const lyric = (song.lyricsTa && song.lyricsTa[0]) || song.titleTa || ''
  const isCurrent = (player?.track ?? player?.current)?.id === song.id

  async function handleShare() {
    setBusy(true)
    setShareState(t('share.generating'))
    try {
      const result = await shareOrDownloadStoryCard(song)
      setShareState(result === 'shared' ? t('share.shared') : t('share.downloaded'))
    } catch {
      setShareState(t('common.noResults'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="section" aria-label={t('home.songOfTheDay')} data-testid="song-of-the-day">
      <div className="section-head">
        <div>
          <h2 className="section-title">{t('home.songOfTheDay')}</h2>
        </div>
      </div>
      <div className="sotd-card">
        {song.cover ? (
          <img src={song.coverSmall || song.cover} onError={(e) => { if (song.cover && e.currentTarget.src !== song.cover) e.currentTarget.src = song.cover }} alt={`${song.titleTa || song.titleEn || song.title} cover`} width={96} height={96} style={{ borderRadius: 16, objectFit: 'cover', flexShrink: 0 }} loading="eager" fetchPriority="high" />
        ) : (
          <span className="cover-placeholder" aria-hidden="true" style={{ width: 96, height: 96, fontSize: '2.5rem', borderRadius: 16 }}>N</span>
        )}
        <div style={{ minWidth: 0, flex: 1 }}>
          {lyric && <p className="sotd-card__lyric" lang="ta">{lyric}</p>}
          <p style={{ margin: '4px 0 0', color: 'var(--muted)' }}>
            {[song.titleEn, song.artist || 'Nandha Music'].filter(Boolean).join(' · ')}
          </p>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => (isCurrent ? player?.playPause?.() : player?.play?.(song, [song, ...(tracksList || []).filter((x) => x.id !== song.id)]))}
            >
              {isCurrent && player?.isPlaying ? t('common.pause') : t('common.play')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={handleShare} disabled={busy}>
              <Icon name="share" size={18} /> {t('home.shareStatus')}
            </button>
          </div>
          {shareState && <p role="status" style={{ margin: '8px 0 0', color: 'var(--muted)', fontSize: '0.875rem' }}>{shareState}</p>}
        </div>
      </div>
    </section>
  )
}

/**
 * Made For You hub (Spotify batch, 27 Nov 2026 — PT-001/002/003/004,
 * F-009): rule-based mixes, no ML, no fake data. Weekly Mix refreshes
 * Mondays (ISO week seed), Release Radar refreshes Fridays (21-day
 * fresh window, honest "Latest" label on fallback), Daylist follows
 * the daypart window, Daily Mix is the existing day-seeded rotation.
 * With today's 1-track catalog each mix honestly holds that track.
 */
function MadeForYou({ tracksList }) {
  const { lang, t, tp } = useI18n()
  const player = usePlayer()
  // Rebuild when likes/follows/hides change (mix inputs are localStorage).
  const [mixVersion, setMixVersion] = useState(0)
  useEffect(() => {
    const bump = () => setMixVersion((v) => v + 1)
    window.addEventListener('nandha-hidden-changed', bump)
    window.addEventListener('nandha-liked-changed', bump)
    window.addEventListener('nandha-followed-changed', bump)
    return () => {
      window.removeEventListener('nandha-hidden-changed', bump)
      window.removeEventListener('nandha-liked-changed', bump)
      window.removeEventListener('nandha-followed-changed', bump)
    }
  }, [])

  const mixes = useMemo(() => {
    const hiddenIds = getHiddenIds()
    const likedIds = getLikedIds()
    const followed = getFollowedArtistIds()
    // No `new Date()` here (react(purity)): buildMix defaults to now
    // internally when no `date` is passed.
    const weekly = buildMix(MIX_IDS.WEEKLY, tracksList, { likedIds, hiddenIds })
    const radar = buildMix(MIX_IDS.RADAR, tracksList, { followedArtistIds: followed, hiddenIds })
    const daylist = buildMix(MIX_IDS.DAYLIST, tracksList, { hiddenIds })
    const daily = buildMix(MIX_IDS.DAILY, tracksList, { hiddenIds })
    return [
      {
        ...weekly,
        title: t('mixes.weekly'),
        sub: tp('mixes.weeklySub', weekly.tracks.length),
        icon: 'calendar',
        tone: 'gold',
      },
      {
        ...radar,
        title: t('mixes.radar'),
        sub: radar.isFallback ? t('mixes.radarLatest') : tp('mixes.radarSub', radar.tracks.length),
        icon: 'radar',
        tone: 'slate',
      },
      {
        ...daylist,
        title: t('mixes.daylist'),
        // Daylist window title follows the UI language (titleTa exists
        // for every window — an English-only subtitle in Tamil UI is a
        // localisation gap, not a fallback).
        sub: `${daylist.window?.[lang === 'ta' ? 'titleTa' : 'titleEn'] || ''} · ${tp('album.tracks', daylist.tracks.length)}`,
        icon: 'sun',
        tone: 'sand',
      },
      {
        ...daily,
        title: t('mixes.daily'),
        sub: tp('album.tracks', daily.tracks.length),
        icon: 'play',
        tone: 'gold',
      },
    ]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracksList, mixVersion, t, tp])

  const visibleMixes = mixes.filter((mix) => mix.tracks.length > 0)
  if (visibleMixes.length === 0) return null
  return (
    <section className="section" aria-label={t('mixes.title')}>
      <div className="section-head">
        <div>
          <h2 className="section-title">{t('mixes.title')}</h2>
        </div>
      </div>
      <div className="mix-grid">
        {visibleMixes.map((mix) => (
          <article key={mix.id} className={`mix-card mix-card--${mix.tone}`}>
            <Link to={`/mix/${mix.id}`} className="mix-card__link">
              <span className="mix-card__glyph" aria-hidden="true">
                <Icon name={mix.icon} size={28} />
              </span>
              <span className="mix-card__title">{mix.title}</span>
              <span className="mix-card__sub">{mix.sub}</span>
            </Link>
            <button
              type="button"
              className="mix-card__play"
              disabled={mix.tracks.length === 0}
              onClick={() => mix.tracks.length > 0 && player?.play?.(mix.tracks[0], mix.tracks)}
              aria-label={`${t('common.play')}: ${mix.title}`}
            >
              <Icon name="play" size={18} />
            </button>
          </article>
        ))}
      </div>
    </section>
  )
}

export default function Home() {
  const { t, tp } = useI18n()
  const navigate = useNavigate()
  const [tab, setTab] = useState('home')
  useEffect(() => { setPageMeta({ url: '/' }); return resetPageMeta }, [])

  // Home feed through the Supabase catalog read layer (B1), with the
  // Redis guard (high priority) on the tracks query: memory ->
  // localStorage -> Redis -> Supabase. No static fallback (28 Nov
  // 2026): while the DB answers, the list is empty and the skeleton
  // shows; when the DB fails, the error state shows.
  // Search is deliberately NOT wired through Redis — unique queries
  // would burn the budget.
  const tracksQuery = useTracks({ publishedOnly: true, guardKey: 'home' })
  // Migration 034: global site settings. 16 Dec 2026 fix: the result
  // was discarded, so Admin -> Site Settings (announcement banner,
  // Artist Pick) saved to the DB but never showed anywhere — "site
  // settings la yathum work agala". Now announcement + Artist Pick
  // render on Home; bio/press photos/contact render on /epk.
  const siteSettings = useSiteSettings().data?.settings
  const albumsQuery = useAlbums()
  const artistsQuery = useArtists()

  const homeTracks = tracksQuery.data || EMPTY_LIST
  // Fast play: warm signed-URL mints for the first visible tracks while
  // idle, so a click does not wait on the mint round-trip (measured
  // 1.2-1.8 s) before audio fetch even starts.
  useEffect(() => {
    if (!homeTracks.length) return undefined
    const warm = () => { homeTracks.slice(0, 6).forEach((tr) => { void prefetchPlayableUrl(tr) }) }
    const idle = window.requestIdleCallback ? window.requestIdleCallback(warm, { timeout: 1500 }) : window.setTimeout(warm, 300)
    return () => { if (window.cancelIdleCallback) window.cancelIdleCallback(idle); else window.clearTimeout(idle) }
  }, [homeTracks])
  const isLoading = tracksQuery.isLoading && homeTracks.length === 0
  // H13: no whole-page death — each query fails independently and its
  // section shows an error + retry instead of blanking Home.
  const tracksError = tracksQuery.isError
  const albumsError = albumsQuery.isError
  const artistsError = artistsQuery.isError

  const player = usePlayer()
  const popularTracks = useMemo(
    () => [...homeTracks].sort((a, b) => (b.plays || 0) - (a.plays || 0)).slice(0, 8),
    [homeTracks],
  )
  // P2-21: albums are read unfiltered (an admin's session sees drafts
  // too) and sorted newest first, so a draft or a future-dated album
  // topped "New releases" before its release day. Only published,
  // released albums are listed.
  const newReleases = useMemo(
    () =>
      (albumsQuery.data || [])
        .filter((album) => album?.status === 'published' && isReleased(album))
        .sort(byReleaseDateDesc)
        .slice(0, 6),
    [albumsQuery.data],
  )
  const genres = useMemo(
    () => [...new Set(homeTracks.map((tr) => tr.genre).filter(Boolean))].slice(0, 12),
    [homeTracks],
  )
  const artistPickTrack = useMemo(
    () => homeTracks.find((tr) => String(tr.id) === String(siteSettings?.artistPickTrackId || '')) || null,
    [homeTracks, siteSettings],
  )
  const featuredArtist = useMemo(() => {
    const list = artistsQuery.data || []
    return list.find((a) => /nandha/i.test(a.name || '')) || list[0] || null
  }, [artistsQuery.data])
  // H10: the count under the featured artist was the number of
  // PLAYLISTS — it is the artist's own track count.
  const featuredArtistTrackCount = useMemo(() => {
    if (!featuredArtist) return 0
    return homeTracks.filter(
      (tr) => String(tr.artistId) === String(featuredArtist.id) || tr.artist === featuredArtist.name,
    ).length
  }, [homeTracks, featuredArtist])

  const daypart = useMemo(() => getDaypart(), [])
  const daypartTracks = useMemo(() => getDaypartTracksFrom(homeTracks), [homeTracks])
  const dailyMix = useMemo(() => getDailyMixFrom(homeTracks), [homeTracks])

  if (isLoading) {
    // CLS root fix (v1.2.37): the old skeleton replaced the whole
    // page with a short popular-only block, so when the catalog
    // arrived the streak hero + tabs + Song of the Day inserted
    // above and #home-panel shifted (live CLS 0.092, panel 0.087).
    // Render the real static shell (greeting, streak, tabs — all
    // local data) and reserve the loaded panel height, so the
    // loaded content swaps in place with no shift.
    return (
      <div>
        <div className="page-head">
          <h1 className="sr-only">Nandha Music — Tamil Devotional, Love &amp; Melody Songs</h1>
          <p className="page-head__title">{t('home.greeting')}</p>
          <p className="tagline">{t('app.tagline')}</p>
        </div>
        <div className="announcement-slot">{siteSettings?.announcement?.trim() ? (<p className="error-state" role="status" data-testid="announcement-banner" style={{ marginBottom: 16 }}>{siteSettings.announcement.trim()}</p>) : null}</div><StreakHero />
        <div className="home-tabs" role="tablist" aria-label={t('home.forYou')}>
          <button type="button" role="tab" aria-selected={tab === 'home'} aria-controls="home-panel" id="home-tab" className="home-tabs__tab" onClick={() => setTab('home')}>
            {t('home.forYou')}
          </button>
          <button type="button" role="tab" aria-selected={tab === 'discover'} aria-controls="discover-panel" id="discover-tab" className="home-tabs__tab" onClick={() => setTab('discover')}>
            {t('discover.title')}
          </button>
        </div>
        <div role="tabpanel" id="home-panel" aria-labelledby="home-tab" className="home-loading-panel" aria-busy="true">
          <div className="home-loading-panel__sotd"><Skeleton height={230} /></div>
          <div className="home-loading-panel__mixes">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} height={136} />)}
          </div>
          <Section title={t('home.popular')}>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="track-card"><Skeleton height={140} /><div style={{ marginTop: 10 }}><Skeleton height={16} /></div><div style={{ marginTop: 6 }}><Skeleton width="60%" height={12} /></div></div>
            ))}
            <div className="home-loading-panel__dailymix" />
            <div className="home-loading-panel__daypart" />
            <div className="home-loading-panel__newreleases" />
            <div className="home-loading-panel__genre" />
            <div className="home-loading-panel__artist" />
          </Section>
        </div>
      </div>
    )
  }

  // H13: a failed tracks query no longer blanks Home — the page
  // renders with an error banner + retry (the sections below read
  // from whatever data did load).

  return (
    <div>
      <div className="page-head">
        <h1 className="sr-only">Nandha Music — Tamil Devotional, Love &amp; Melody Songs</h1>
        <p className="page-head__title">{t('home.greeting')}</p>
        <p className="tagline">{t('app.tagline')}</p>
      </div>

      
        <div className="announcement-slot">{siteSettings?.announcement?.trim() ? (<p className="error-state" role="status" data-testid="announcement-banner" style={{ marginBottom: 16 }}>{siteSettings.announcement.trim()}</p>) : null}</div><StreakHero />

      <div className="home-tabs" role="tablist" aria-label={t('home.forYou')}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'home'}
          aria-controls="home-panel"
          id="home-tab"
          className="home-tabs__tab"
          onClick={() => setTab('home')}
        >
          {t('home.forYou')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'discover'}
          aria-controls="discover-panel"
          id="discover-tab"
          className="home-tabs__tab"
          onClick={() => setTab('discover')}
        >
          {t('discover.title')}
        </button>
      </div>

      {tab === 'discover' ? (
        <div role="tabpanel" id="discover-panel" aria-labelledby="discover-tab" style={{ marginTop: 12 }}>
          <DiscoverFeed style={{ height: 'min(72dvh, 640px)' }} />
          <p style={{ marginTop: 12 }}>
            <Link className="btn btn-ghost btn-sm" to="/discover">{t('discover.title')} →</Link>
          </p>
        </div>
      ) : (
        <div role="tabpanel" id="home-panel" aria-labelledby="home-tab">
          {tracksError && (
            <div className="error-state" role="alert" style={{ marginBottom: 16 }}>
              {t('common.loadError')}{' '}
              <button type="button" className="btn btn-primary btn-sm" onClick={() => tracksQuery.refetch()}>
                {t('common.retry')}
              </button>
            </div>
          )}
          {homeTracks.length === 0 && !tracksError ? (
            <EmptyState
              title={t('common.noResults')}
              message={t('home.emptyCatalog')}
              action={<Link className="btn btn-primary" to="/search">{t('search.browse')}</Link>}
            />
          ) : (
            <>
              <SongOfTheDay tracksList={homeTracks} />

              {artistPickTrack && (
                <Section title={t('home.artistPick')}>
                  <TrackCard track={artistPickTrack} />
                </Section>
              )}

              <MadeForYou tracksList={homeTracks} />

              {daypartTracks.length > 0 && (
              <section className="section" aria-label={`${daypart.labelTa} · ${daypart.labelEn}`} data-testid="daypart-section">
                <div className="section-head">
                  <div>
                    <h2 className="section-title">
                      <span lang="ta">{daypart.labelTa}</span> · {daypart.labelEn}
                    </h2>
                    <p className="section-subtitle">{daypart.genres.join(' · ')}</p>
                  </div>
                </div>
                  <div className="list-stack">
                    {daypartTracks.slice(0, 5).map((track, i) => (
                      <TrackRow key={track.id} track={track} index={i} queue={daypartTracks} />
                    ))}
                  </div>
              </section>
              )}

              <section className="section" aria-label={t('home.dailyMix')} data-testid="daily-mix">
                <div className="section-head">
                  <div>
                    <h2 className="section-title">{t('home.dailyMix')}</h2>
                    <p className="section-subtitle">{tp('playlists.tracks', dailyMix.length)}</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => dailyMix.length > 0 && player?.play?.(dailyMix[0], dailyMix)}
                    disabled={dailyMix.length === 0}
                  >
                    {t('common.playAll')}
                  </button>
                </div>
                <div className="section-row" tabIndex={0} role="region" aria-label={t('home.dailyMix')}>
                  {dailyMix.map((track) => (
                    <TrackCard key={track.id} track={track} queue={dailyMix} />
                  ))}
                </div>
              </section>

              <Section title={t('home.popular')} to="/search">
                {popularTracks.map((track) => (
                  <TrackCard key={track.id} track={track} queue={popularTracks} />
                ))}
              </Section>

              <Section title={t('home.newReleases')}>
                {albumsError ? (
                  <div className="error-state" role="alert">
                    {t('common.loadError')}{' '}
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => albumsQuery.refetch()}>
                      {t('common.retry')}
                    </button>
                  </div>
                ) : newReleases.length === 0 ? (
                  <EmptyState title={t('common.noResults')} message={t('home.emptyCatalog')} />
                ) : (
                  newReleases.map((album) => (
                    <article className="track-card" key={album.id}>
                      <Link to={`/album/${album.slug || album.id}`} className="card-link">
                        {album.cover ? (
                          <img className="track-card__cover" src={album.coverSmall || album.cover} onError={(e) => { if (album.cover && e.currentTarget.src !== album.cover) e.currentTarget.src = album.cover }} alt={`${album.titleTa || album.title || album.titleEn} album cover`} loading="lazy" width={400} height={400} />
                        ) : (
                          <span className="cover-placeholder track-card__cover" aria-hidden="true" style={{ fontSize: '3rem', aspectRatio: '1', width: '100%', height: 'auto' }}>N</span>
                        )}
                        <h3 className="track-card__title">{album.titleTa || album.title || album.titleEn}</h3>
                        <p className="track-card__artist">{[album.artist || 'Nandha Music', album.releaseDate].filter(Boolean).join(' · ')}</p>
                      </Link>
                    </article>
                  ))
                )}
              </Section>

              <section className="section" aria-label={t('home.browseGenre')}>
                <div className="section-head">
                  <div>
                    <h2 className="section-title">{t('home.browseGenre')}</h2>
                  </div>
                </div>
                <div className="chip-row">
                  {genres.length === 0 ? (
                    <span style={{ color: 'var(--muted)' }}>{t('common.noResults')}</span>
                  ) : (
                    genres.map((genre) => (
                      <button key={genre} type="button" className="chip" onClick={() => navigate(`/search?genre=${encodeURIComponent(genre)}`)}>
                        {genre}
                      </button>
                    ))
                  )}
                </div>
              </section>

              {artistsError && !featuredArtist && (
                <section className="section" aria-label={t('home.featuredArtist')}>
                  <div className="error-state" role="alert">
                    {t('common.loadError')}{' '}
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => artistsQuery.refetch()}>
                      {t('common.retry')}
                    </button>
                  </div>
                </section>
              )}

              {featuredArtist && (
                <section className="section" aria-label={t('home.featuredArtist')}>
                  <div className="hero-card">
                    {featuredArtist.photo ? (
                      <img src={featuredArtist.photo} alt={`${featuredArtist.name} photo`} width={96} height={96} style={{ borderRadius: 16, objectFit: 'cover', flexShrink: 0 }} loading="lazy" />
                    ) : (
                      <span className="cover-placeholder" aria-hidden="true" style={{ width: 96, height: 96, fontSize: '2.5rem', borderRadius: 16 }}>N</span>
                    )}
                    <div style={{ minWidth: 0 }}>
                      <h2 className="hero-card__title">{featuredArtist.name}</h2>
                      <p className="hero-card__text">
                        {(featuredArtist.bioEn || featuredArtist.bioTa || '').slice(0, 140)}
                      </p>
                      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                        <Link className="btn btn-primary btn-sm" to={`/artist/${featuredArtist.slug || featuredArtist.id}`}>{t('common.viewArtist')}</Link>
                        <Link className="btn btn-ghost btn-sm" to="/epk">{t('artist.pressKit')}</Link>
                      </div>
                    </div>
                  </div>
                  <p style={{ color: 'var(--muted)', fontSize: '0.875rem', marginTop: 12 }}>
                    {tp('playlists.tracks', featuredArtistTrackCount)}
                  </p>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}

// Nandha Music — app shell.
// Monolith SPA: one Vite build + Supabase (BaaS) + signed Supabase
// Storage audio + Upstash cache.
// Providers: Language (i18n) → Auth → QueryClient → Player.
// Routes are code-split with React.lazy (performance budget: admin + EPK
// load only when visited). Mobile: bottom nav + mini-player above it.
// Desktop (≥1024px): left sidebar; mini-player at the very bottom.
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate, Link, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { LanguageProvider, useI18n } from './lib/i18n.js'
import { AuthProvider } from './lib/AuthProvider.jsx'
import { useAuth } from './lib/auth.jsx'
import { PlayerProvider } from './player/PlayerContext.jsx'
import { usePlayer } from './player/usePlayer.js'
import { queryClientOptions, bindQueryClient, flushPlays } from './lib/cache.js'
import { registerServiceWorker, hardRefreshForUpdate } from './lib/pwa.js'
import Sidebar, { BottomNav } from './components/Sidebar.jsx'
import TopBar from './components/TopBar.jsx'
import Footer from './components/Footer.jsx'
import ConsentBanner from './components/ConsentBanner.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { Skeleton } from './components/EmptyState.jsx'
import { ArtistLoading } from './components/DetailStates.jsx'
import PlayerBar from './player/PlayerBar.jsx'
import { ToastProvider } from './lib/ToastProvider.jsx'
import { syncAllOnSignIn, clearSyncUser } from './lib/userLibrary.js'
import { syncRecentSearchesOnSignIn, clearRecentSyncUser } from './lib/serverSearch.js'
// v1.2.19 speed: Search, MobilePlayer and the Aarti watcher are lazy
// chunks. Search used to be eager because the old fallback flashed a
// bare "Loading…"; the page-shaped LoadingFallback below removed that
// flash, so the chunk no longer needs to ride the first paint.
// MobilePlayer only opens on tap; the watcher only schedules alarms.
const Search = lazy(() => import('./pages/Search.jsx').catch((err) => { try { if (!sessionStorage.getItem('nm:search-chunk-retry')) { sessionStorage.setItem('nm:search-chunk-retry', '1'); window.location.reload(); } } catch { /* ignore */ } throw err; }));
const MobilePlayer = lazy(() => import('./player/MobilePlayer.jsx'))
const AartiAlarmWatcher = lazy(() => import('./components/AartiAlarmWatcher.jsx'))

// Code-split pages (default exports, so React.lazy works).
const Home = lazy(() => import('./pages/Home.jsx'))
const Discover = lazy(() => import('./pages/Discover.jsx'))
const Library = lazy(() => import('./pages/Library.jsx'))
const Liked = lazy(() => import('./pages/Liked.jsx'))
const Playlists = lazy(() => import('./pages/Playlists.jsx'))
const PlaylistDetail = lazy(() => import('./pages/PlaylistDetail.jsx'))
const Artist = lazy(() => import('./pages/Artist.jsx'))
const Album = lazy(() => import('./pages/Album.jsx'))
// Track deep link (H1): shared /track/:id URLs used to hit the catch-all
// and bounce home. The page resolves the track and opens the player.
const Track = lazy(() => import('./pages/Track.jsx'))
const MixPage = lazy(() => import('./pages/MixPage.jsx'))
const EPK = lazy(() => import('./pages/EPK.jsx'))
const Profile = lazy(() => import('./pages/Profile.jsx'))
// Item 7 (27 Nov 2026): /settings is its own route — the ONE settings
// surface (playback, language, notifications, privacy, about).
const Settings = lazy(() => import('./pages/Settings.jsx'))
// Login is unlinked in the public UI — the admin opens /login directly.
const Login = lazy(() => import('./pages/Login.jsx'))
// Item 06 (29 Nov 2026): forgot/reset password pages.
const ForgotPassword = lazy(() => import('./pages/ForgotPassword.jsx'))
const ResetPassword = lazy(() => import('./pages/ResetPassword.jsx'))
// Item 17: artist self-service submission page.
const SubmitTrack = lazy(() => import('./pages/SubmitTrack.jsx'))
// Legal pages (lazy — only downloaded when visited).
const Privacy = lazy(() => import('./pages/legal/Privacy.jsx'))
const Terms = lazy(() => import('./pages/legal/Terms.jsx'))
const Cookies = lazy(() => import('./pages/legal/Cookies.jsx'))
const Refund = lazy(() => import('./pages/legal/Refund.jsx'))
// Branded 404 (N8): unknown paths show this instead of bouncing home.
const NotFound = lazy(() => import('./pages/NotFound.jsx'))

// Build id baked into this bundle (written by scripts/write-version.mjs
// on every build). Compared against the live /version.json below.
import versionInfo from './version.json'
const RUNNING_BUILD_ID = versionInfo?.buildId || ''

// Admin (lazy — only downloaded when an admin opens /admin).
const AdminLayout = lazy(() => import('./admin/AdminLayout.jsx'))
const Dashboard = lazy(() => import('./admin/Dashboard.jsx'))
const TracksAdmin = lazy(() => import('./admin/TracksAdmin.jsx'))
const TrackEditor = lazy(() => import('./admin/TrackEditor.jsx'))
const AlbumsAdmin = lazy(() => import('./admin/AlbumsAdmin.jsx'))
const ArtistsAdmin = lazy(() => import('./admin/ArtistsAdmin.jsx'))
const LyricsAdmin = lazy(() => import('./admin/LyricsAdmin.jsx'))
const PlaylistsAdmin = lazy(() => import('./admin/PlaylistsAdmin.jsx'))
const UsersAdmin = lazy(() => import('./admin/UsersAdmin.jsx'))
const AuditLog = lazy(() => import('./admin/AuditLog.jsx'))
const ReviewQueue = lazy(() => import('./admin/ReviewQueue.jsx'))
const RoyaltiesAdmin = lazy(() => import('./admin/RoyaltiesAdmin.jsx'))
const Analytics = lazy(() => import('./admin/Analytics.jsx'))
const SiteSettings = lazy(() => import('./admin/SiteSettings.jsx'))

const queryClient = new QueryClient(queryClientOptions)
bindQueryClient(queryClient)

function LoadingFallback() {
  const { pathname } = useLocation()
  const isHomeRoute = pathname === '/'
  const isArtistRoute = pathname.startsWith('/artist/')
  // Page-shaped skeleton (Spotify batch, 27 Nov 2026 — no-flicker rule):
  // the old fallback was a bare "Loading…" line, so every lazy route
  // change flashed a one-line stub before the page's own skeleton
  // appeared (the same flash that made Search eager). These bars match
  // the standard page layout — page-head title + subtitle + list rows —
  // so the chunk swap has no layout jump. Home needs the same panel
  // reserve as its data-loading shell; otherwise its lazy chunk moves
  // the footer from the viewport to below the fold.
  if (isArtistRoute) return <ArtistLoading />

  return (
    <div
      aria-live="polite"
      data-route-loading=""
      style={{ minHeight: isHomeRoute ? 'calc(100dvh + 2050px)' : 'calc(100dvh + 180px)' }}
    >
      <div className="page-head" style={{ marginTop: 12 }}>
        <Skeleton width="55%" height={28} />
        <div style={{ marginTop: 8 }}><Skeleton width="40%" height={16} /></div>
      </div>
      <div className="section" aria-label="loading">
        <Skeleton height={64} lines={4} />
      </div>
    </div>
  )
}

/**
 * Deploy freshness: checks whether the live site has a newer build than
 * the one this tab loaded. Runs on mount, when the tab becomes visible,
 * and every 5 minutes. Shows a slim banner + Refresh button ONLY — it
 * never auto-reloads (a reload mid-song would cut playback). The fetch
 * uses cache: 'no-store' and the service worker never caches
 * /version.json, so the check always sees the live build id.
 */
function useVersionCheck() {
  const [updateAvailable, setUpdateAvailable] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function check() {
      try {
        const res = await fetch('/version.json', { cache: 'no-store' })
        if (!res.ok) return
        const data = await res.json()
        if (!cancelled && data?.buildId && data.buildId !== RUNNING_BUILD_ID) {
          setUpdateAvailable(true)
        }
      } catch {
        /* offline or version file not deployed yet — ignore */
      }
    }
    // check() never rejects (it try/catches internally), but the
    // .catch keeps the floating promise explicit for S9383.
    check().catch(() => {})
    const interval = setInterval(() => {
      check().catch(() => {})
    }, 5 * 60 * 1000)
    function onVisible() {
      if (document.visibilityState === 'visible') check().catch(() => {})
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  return updateAvailable
}

function UpdateBanner() {
  const { t } = useI18n()
  const updateAvailable = useVersionCheck()
  if (!updateAvailable) return null
  return (
    <div className="update-banner" role="status">
      <span>{t('app.newVersion')}</span>
      <button
        type="button"
        className="update-banner__btn"
        onClick={() => { hardRefreshForUpdate().catch(() => window.location.reload()) }}
      >
        {t('app.refresh')}
      </button>
    </div>
  )
}

// Item 06 (29 Nov 2026): session-expiry banner. Supabase silently
// refreshes tokens (autoRefreshToken); when the refresh token itself
// is dead, auth.jsx sets sessionExpired and this banner says so
// plainly — "Sign in again" — instead of silently dropping the user
// to guest. It never shows after an explicit sign-out (auth.jsx only
// sets the flag when a live session dies unexpectedly). Dismissable;
// it does not block listening (guests hear the 5-second preview).
function SessionExpiredBanner() {
  const { t } = useI18n()
  const { sessionExpired, dismissSessionExpired, user } = useAuth()
  if (!sessionExpired || user) return null
  return (
    <div className="update-banner" role="alert">
      <span>{t('auth.sessionExpired')}</span>
      <Link
        to="/login"
        className="update-banner__btn"
        onClick={dismissSessionExpired}
      >
        {t('auth.signInAgain')}
      </Link>
      <button
        type="button"
        className="update-banner__btn"
        onClick={dismissSessionExpired}
        aria-label={t('common.close')}
      >
        {t('common.close')}
      </button>
    </div>
  )
}

// ResettableBoundary (27 Nov 2026 — click/loading fix; M14, 28 Nov):
// the route boundary that clears a latched error fallback when the
// user navigates (see ErrorBoundary getDerivedStateFromProps). The
// key is pathname + search + hash, not pathname alone — a query-only
// navigation (/search?q=a -> /search?q=b) must reset the latch too.
// Must live inside BrowserRouter (useLocation) — all three usages
// below are.
function ResettableBoundary({ children }) {
  const { pathname, search, hash } = useLocation()
  return <ErrorBoundary resetKey={`${pathname}${search}${hash}`}>{children}</ErrorBoundary>
}

function AppShell() {
  const location = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [location.pathname])
  const { role, user } = useAuth()
  // Item 8 (27 Nov 2026): sync the user's library (likes, follows,
  // playlists) to Supabase once per sign-in; forget the sync user on
  // sign-out so later write-through calls stay local. Guests never
  // sync. The merge is best-effort — a missing table or a failed
  // call leaves the local data exactly as it was.
  const syncedUserRef = useRef(null)
  useEffect(() => {
    if (user?.id) {
      if (syncedUserRef.current === user.id) return
      syncedUserRef.current = user.id
      syncAllOnSignIn(user).catch(() => {})
      // Item 18: recent searches sync alongside the library merge.
      syncRecentSearchesOnSignIn(user).catch(() => {})
    } else if (syncedUserRef.current) {
      syncedUserRef.current = null
      clearSyncUser()
      clearRecentSyncUser()
    }
  }, [user])
  // PostHog stays anonymous (PR #115 fix): no identify(), so no
  // email/account id ever reaches analytics — Privacy page promise.
  // Mobile audit item 1: when no player is active, don't reserve the
  // mini-player share of the bottom chrome — .app-layout.no-player
  // drops --chrome-bottom to the nav alone (mobile) or 0 (desktop),
  // so the content and the consent banner sit that much higher.
  const { track } = usePlayer()
  const isAdminRoute = location.pathname.startsWith('/admin')

  if (isAdminRoute) {
    return (
      <>
        <div className="banner-stack">
          <UpdateBanner />
          <SessionExpiredBanner />
        </div>
        <ResettableBoundary>
          <Suspense fallback={<LoadingFallback />}>
            <Routes>
              <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<Dashboard />} />
              <Route path="tracks" element={<TracksAdmin />} />
              <Route path="tracks/new" element={<TrackEditor />} />
              <Route path="tracks/:id/edit" element={<TrackEditor />} />
              <Route path="albums" element={<AlbumsAdmin />} />
              <Route path="artists" element={<ArtistsAdmin />} />
              <Route path="lyrics" element={<LyricsAdmin />} />
              <Route path="playlists" element={<PlaylistsAdmin />} />
              <Route path="users" element={<UsersAdmin />} />
              <Route path="audit-log" element={<AuditLog />} />
              <Route path="review" element={<ReviewQueue />} />
              <Route path="royalties" element={<RoyaltiesAdmin />} />
              <Route path="analytics" element={<Analytics />} />
              <Route path="settings" element={<SiteSettings />} />
            </Route>
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </Routes>
          </Suspense>
        </ResettableBoundary>
      </>
    )
  }

  return (
    <>
      <div className="banner-stack">
        <UpdateBanner />
        <SessionExpiredBanner />
      </div>
      <div className={track ? 'app-layout' : 'app-layout no-player'}>
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        <Sidebar role={role} />
        <div className="app-main-wrap">
          <TopBar />
          <main id="main" className="main" tabIndex={-1}>
            <ResettableBoundary>
              <Suspense fallback={<LoadingFallback />}>
                <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/discover" element={<Discover />} />
                <Route path="/search" element={<Search />} />
                <Route path="/library" element={<Library />} />
                <Route path="/liked" element={<Liked />} />
                <Route path="/playlists" element={<Playlists />} />
                <Route path="/playlist/:id" element={<PlaylistDetail />} />
                <Route path="/artist/:id" element={<Artist />} />
                <Route path="/album/:id" element={<Album />} />
                <Route path="/track/:id" element={<Track />} />
                <Route path="/mix/:id" element={<MixPage />} />
                <Route path="/epk" element={<EPK />} />
                <Route path="/profile" element={<Profile />} />
                <Route path="/submit" element={<SubmitTrack />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/login" element={<Login />} />
                <Route path="/signup" element={<Navigate to="/login?mode=signup" replace />} />
                <Route path="/press" element={<Navigate to="/epk" replace />} />
                <Route path="/artist" element={<Navigate to="/discover" replace />} />
                <Route path="/about" element={<Navigate to="/epk" replace />} />
                <Route path="/forgot-password" element={<ForgotPassword />} />
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route path="/privacy" element={<Privacy />} />
                <Route path="/terms" element={<Terms />} />
                <Route path="/cookies" element={<Cookies />} />
                <Route path="/refund" element={<Refund />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
              </Suspense>
            </ResettableBoundary>
          </main>
          <Footer />
        </div>
        <BottomNav />
        <PlayerBar />
        {/* Gap-fix gate: a lazy shell chunk 404 (stale shell after deploy)
            must not crash the whole app / remove the <main> landmark. */}
        <ErrorBoundary>
          <Suspense fallback={null}>
            <MobilePlayer />
          </Suspense>
        </ErrorBoundary>
        <ConsentBanner />
        {/* Item 7: the Aarti alarm watches from the shell, on every
            route — it used to live in Home's hero and only fired there. */}
        <ErrorBoundary>
          <Suspense fallback={null}>
            <AartiAlarmWatcher />
          </Suspense>
        </ErrorBoundary>
      </div>
    </>
  )
}

export default function App() {
  useEffect(() => {
    // PWA: register the service worker in production builds only, so
    // `npm run dev` never serves a stale cached shell while developing.
    // registerServiceWorker() is async — a failed registration must not
    // surface as an unhandled rejection (S9383).
    if (import.meta.env.PROD) registerServiceWorker().catch(() => {})
    // Item 19: drain any plays queued offline in an earlier session
    // (tab closed before reconnect). No-op when the queue is empty.
    flushPlays().catch(() => {})
  }, [])

  return (
    <LanguageProvider>
      <AuthProvider>
        <QueryClientProvider client={queryClient}>
          <PlayerProvider>
            <BrowserRouter>
              {/* Top-level boundary: catches provider / router failures
                  above AppShell (the per-Suspense boundaries inside
                  AppShell catch route render + lazy-chunk failures). */}
              <ToastProvider>
                <ResettableBoundary>
                  <AppShell />
                </ResettableBoundary>
              </ToastProvider>
            </BrowserRouter>
          </PlayerProvider>
        </QueryClientProvider>
      </AuthProvider>
    </LanguageProvider>
  )
}

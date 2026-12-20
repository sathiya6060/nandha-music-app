import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useI18n } from '../lib/i18n.js'
import { useAuth } from '../lib/auth.jsx'
import Logo from './Logo.jsx'
import Icon from './Icons.jsx'
import LanguageSwitcher from './LanguageSwitcher.jsx'

/**
 * Top bar: logo, desktop search, language switcher, account.
 *
 * Item 6 (27 Nov 2026): guests see Sign in / Sign up here (listening
 * still works with no account — guests hear a 5-second preview, and
 * /login?mode=signup creates a free listener account). Signed-in users
 * see an avatar menu (Profile, Settings, Admin for the allowlisted
 * admin email, Sign out). /login stays reachable directly too.
 *
 * The search box follows the URL ?q= — the same single source of truth
 * as the in-page search box — so the two never disagree. The sync is
 * skipped while this input is focused, so typing here is never
 * clobbered by the in-page box writing its debounced query to the URL.
 */
export default function TopBar() {
  const { t } = useI18n()
  // 28 Nov 2026 (live-verify): the header briefly showed "Sign in /
  // Sign up" after sign-in, before the account button appeared —
  // user is null while the session is still settling, and the old
  // render keyed the signed-out buttons off user alone. While
  // loading is true the header shows a CTA-shaped skeleton that
  // preserves the action footprint without exposing signed-out links.
  const { user, isAdmin, signOut, loading } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const [query, setQuery] = useState(() => searchParams.get('q') || searchParams.get('genre') || '')
  const [focused, setFocused] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef(null)

  // The search box follows the URL ?q= — the same single source of
  // truth as the in-page search box — so the two never disagree. The
  // sync is skipped while this input is focused, so typing here is
  // never clobbered by the in-page box writing its debounced query
  // to the URL.
  //
  // Item 10 (29 Nov 2026): adjusted during render instead of in an
  // effect (react/set-state-in-effect) — the documented "adjusting
  // state when a prop changes" pattern. The guard compares the URL
  // string + focus flag, so typing (which changes neither) never
  // re-syncs, and losing focus after a navigation re-syncs once.
  const [prevSearch, setPrevSearch] = useState(location.search)
  const [prevFocused, setPrevFocused] = useState(false)
  if (prevSearch !== location.search || prevFocused !== focused) {
    setPrevSearch(location.search)
    setPrevFocused(focused)
    if (!focused) setQuery(searchParams.get('q') || searchParams.get('genre') || '')
  }

  // Close the account menu on Back/forward (the menu Links already
  // close it for taps; programmatic navigations from inside the menu
  // close it first). A popstate listener — not a pathname effect —
  // so no set-state-in-effect warning.
  useEffect(() => {
    const onPopState = () => setMenuOpen(false)
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  // Close the account menu on outside click / Escape.
  useEffect(() => {
    if (!menuOpen) return undefined
    const onPointerDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false)
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  // Live search on the /search page (v1.2.44): typing in this box used
  // to do nothing until Enter/submit, so a junk query left the genre
  // page showing with no "No results" state (17 Dec 2026 UI/UX audit).
  // While already on /search, debounce-write ?q= (replace, no history
  // spam) — the Search page settles it live and shows its empty state.
  // Off /search the box keeps the submit-to-navigate behaviour below.
  useEffect(() => {
    if (location.pathname !== '/search') return undefined
    const timer = setTimeout(() => {
      const q = query.trim()
      const current = searchParams.get('q') || ''
      if (q === current) return
      navigate(q ? `/search?q=${encodeURIComponent(query)}` : '/search', { replace: true })
    }, 300)
    return () => clearTimeout(timer)
  }, [query, location.pathname, searchParams, navigate])

  function handleSearchSubmit(e) {
    e.preventDefault()
    const q = query.trim()
    if (q) navigate(`/search?q=${encodeURIComponent(q)}`)
    else navigate('/search')
  }

  async function handleSignOut() {
    setMenuOpen(false)
    try {
      await signOut()
    } catch {
      // Sign-out is best-effort; the auth listener clears the user
      // even when the server call fails.
    }
    navigate('/', { replace: true })
  }

  const initial = (user?.email || user?.name || 'N').trim().charAt(0).toUpperCase()

  return (
    <header className="topbar" style={{minHeight:61}}>
      <Link to="/" aria-label="Nandha Music" style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
        <Logo size={44} />
      </Link>

      <form className="topbar__search search-box" role="search" onSubmit={handleSearchSubmit}>
        <span className="search-box__icon" aria-hidden="true"><Icon name="search" size={18} /></span>
        <input name="topbar-input-1"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={t('common.searchPlaceholder')}
          aria-label={t('common.searchPlaceholder')}
        />
      </form>

      <div className="topbar__actions" style={{flexWrap:'nowrap',height:44,minHeight:44,alignItems:'center'}}>
        <LanguageSwitcher />
        {loading ? (
          <div className="topbar__auth topbar__auth-loading" style={{flexWrap:'nowrap',height:44,minHeight:44,alignItems:'center'}} aria-hidden="true">
            <span className="btn btn-ghost topbar__auth-btn loading-skeleton">{t('nav.signIn')}</span>
            <span className="btn btn-primary topbar__auth-btn loading-skeleton">{t('nav.signUp')}</span>
          </div>
        ) : !user ? (
          <div className="topbar__auth" style={{flexWrap:'nowrap',height:44,minHeight:44,alignItems:'center'}}>
            <Link className="btn btn-ghost topbar__auth-btn" to="/login">
              {t('nav.signIn')}
            </Link>
            <Link className="btn btn-primary topbar__auth-btn" to="/login?mode=signup">
              {t('nav.signUp')}
            </Link>
          </div>
        ) : (
          <div className="topbar__account" ref={menuRef}>
            <button
              type="button"
              className="topbar__avatar"
              onClick={() => setMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`${t('nav.account')}: ${user.email || user.name || ''}`}
            >
              {initial}
            </button>
            {menuOpen && (
              <div className="topbar__menu" role="menu" aria-label={t('nav.account')}>
                {user.email && (
                  <div className="topbar__menu-email" aria-hidden="true">{user.email}</div>
                )}
                <Link role="menuitem" className="topbar__menu-item" to="/profile" onClick={() => setMenuOpen(false)}>
                  {t('nav.profile')}
                </Link>
                <Link role="menuitem" className="topbar__menu-item" to="/settings" onClick={() => setMenuOpen(false)}>
                  {t('nav.settings')}
                </Link>
                {isAdmin && (
                  <Link role="menuitem" className="topbar__menu-item" to="/admin" onClick={() => setMenuOpen(false)}>
                    {t('nav.admin')}
                  </Link>
                )}
                <button type="button" role="menuitem" className="topbar__menu-item" onClick={handleSignOut}>
                  {t('auth.signOut')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  )
}

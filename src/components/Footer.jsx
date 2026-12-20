import { Link } from 'react-router-dom'
import { useIsFetching } from '@tanstack/react-query'
import { useI18n } from '../lib/i18n.js'

/**
 * Public footer (Fix 11). Slim: copyright line + the four legal links.
 * Rendered at the end of the public pages (inside .app-main-wrap, after
 * <main>). It is in normal flow, so it never covers content; the fixed
 * bottom chrome (nav + mini-player + consent banner) is reserved BELOW
 * it by `.app-layout .app-footer` in theme.css (P2-23, 10 Dec 2026 —
 * before that the reservation sat above it, inside .main, and the
 * legal links ended up under the fixed chrome at page end).
 */
export default function Footer() {
  const { t } = useI18n()
  // CLS (deploy #40: footer entering the viewport was 0.2338 on /artist,
  // 0.03 on /signup): while a page is still loading its first data the
  // footer keeps its box but is invisible, and it shows only once the
  // content above has its final height. A node that appears is not a
  // layout shift; a visible one that moves is. Background refetches do
  // not count (their data already exists).
  const initialLoads = useIsFetching({ predicate: (q) => q.state.data === undefined })
  return (
    <footer className="app-footer" data-ready={initialLoads === 0 ? 'true' : 'false'}>
      <p className="app-footer__copy">{t('footer.copyright')}</p>
      <nav className="app-footer__links" aria-label={t('footer.legal')}>
        <Link to="/privacy">{t('legal.privacy')}</Link>
        <Link to="/terms">{t('legal.terms')}</Link>
        <Link to="/cookies">{t('legal.cookies')}</Link>
        <Link to="/refund">{t('legal.refund')}</Link>
      </nav>
    </footer>
  )
}

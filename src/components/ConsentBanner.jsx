import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../lib/i18n.js'
import { usePlayer } from '../player/usePlayer.js'
import {
  CONSENT_CHANGED_EVENT,
  getConsent,
  recordConsent,
} from '../lib/consent.js'

/**
 * Cookie consent banner (Fix 9). Shown on first visit only; the choice is
 * stored in localStorage under 'nandha-consent' as a versioned record
 * { choice, timestamp, version } (src/lib/consent.js — the same
 * contract the analytics work records against). Declining changes nothing
 * about how the app works — consent only governs optional/marketing
 * cookies, and the app sets none (see /cookies). The banner never blocks
 * the app: it sits above the bottom nav and can be dismissed either way.
 *
 * Re-opening: Settings → "Change cookie choices" clears the record,
 * which dispatches CONSENT_CHANGED_EVENT — this banner listens for it
 * and asks again without a reload.
 *
 * 27 Nov 2026 (mobile audit, item 1): the old banner was ~220px tall on
 * phones — the text links carried min-height:44px inline-flex, which
 * inflated the text line to 44px, and the text itself was 3 lines. It is
 * now a compact two-row card: a short text line, then one row holding
 * the legal links and the Accept/Decline actions. It also hides while
 * the guest gate prompt or a player notice is showing — both sit above
 * the mini-player at a higher z-index and used to cover this banner's
 * Accept button.
 *
 * 30 Nov 2026 (mobile UI fix, D1): the fixed banner used to cover page
 * content (91px overlap on the Song-of-the-Day Play button at 390px)
 * because .main reserved no room for it. The banner now measures its
 * own height and publishes it as --consent-banner-h (height + the 12px
 * gap), and .main adds that variable to its bottom padding — the
 * reservation collapses when the banner hides, and it absorbs the
 * taller 44px buttons (D5) without a hardcoded height.
 */
export default function ConsentBanner() {
  const { t } = useI18n()
  const { previewEnded, notice } = usePlayer()
  // Item 10 (29 Nov 2026): lazy init instead of a mount effect that
  // called setVisible (react/set-state-in-effect). The choice is
  // fixed for the visit — it only changes via choose() below or via
  // CONSENT_CHANGED_EVENT (Settings → "Change cookie choices" clears
  // the record). getConsent() is storage-safe (returns null when
  // localStorage is unavailable), so no try/catch is needed here.
  const [visible, setVisible] = useState(() => getConsent() === null)
  const bannerRef = useRef(null)

  useEffect(() => {
    const check = () => setVisible(getConsent() === null)
    window.addEventListener(CONSENT_CHANGED_EVENT, check)
    return () => window.removeEventListener(CONSENT_CHANGED_EVENT, check)
  }, [])

  // CLS (#134, 17 Dec 2026): publish quantized to 8px with hysteresis —
  // Math.ceil((offsetHeight + 12) / 8) * 8, ignoring changes under 8px.
  // Raw offsetHeight re-publishing on ResizeObserver after the font
  // swap moved footer.app-footer by the delta (0.068).
  // Only the chosen/hidden state writes 0px (click-initiated).
  // useLayoutEffect still runs before the early return below —
  // hooks must run unconditionally. The visible branch intentionally
  // The first publish runs in useLayoutEffect, before first paint.
  //
  useLayoutEffect(() => {
    const el = bannerRef.current
    const root = document.documentElement
    if (!visible || previewEnded || notice || !el) {
      // Explicit 0px (v1.2.44), not removeProperty: theme.css now carries
      // a pre-paint default reserve, so removing the inline value would
      // resurrect the reserve for users who already chose.
      root.style.setProperty('--consent-banner-h', '0px')
      return undefined
    }
     const set = () => { const next = Math.ceil((el.offsetHeight + 12) / 8) * 8; const current = parseFloat(root.style.getPropertyValue('--consent-banner-h')) || 0; if (Math.abs(next - current) < 8) return; root.style.setProperty('--consent-banner-h', next + 'px') }; set(); if (typeof ResizeObserver !== 'undefined') { const ro = new ResizeObserver(set); ro.observe(el); return () => { ro.disconnect(); root.style.setProperty('--consent-banner-h', '0px') } } window.addEventListener('resize', set); return () => { window.removeEventListener('resize', set); root.style.setProperty('--consent-banner-h', '0px') } }, [visible, previewEnded, notice])

  // Never cover (or be covered over) the gate prompt / notice buttons:
  // the prompt lives inside the player bar (z-index 95) above this
  // banner (z-index 90). The banner returns as soon as the prompt or
  // notice clears; the choice is still asked on the next visit if none
  // was made. The notice auto-clears after 4s (PlayerContext).
  if (!visible || previewEnded || notice) return null

  const choose = (value) => {
    // recordConsent (consent.js) stores { choice, timestamp, version }
    // and dispatches the change event — the banner hides for this visit
    // either way, even if storage is unavailable (then it simply asks
    // again next visit). No analytics event or script loads before this
    // accept (item #5 reads the same record — see analytics.js).
    recordConsent(value)
    setVisible(false)
  }

  return (
    <div className="consent-banner" ref={bannerRef} role="region" aria-label={t('consent.title')}>
      <p className="consent-banner__text">{t('consent.text')}</p>
      <div className="consent-banner__row">
        <div className="consent-banner__links">
          <Link to="/cookies">{t('legal.cookiesShort')}</Link>
          <Link to="/privacy" className="consent-banner__links-privacy">{t('legal.privacyShort')}</Link>
        </div>
        <div className="consent-banner__actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => choose('accepted')}
          >
            {t('consent.accept')}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => choose('declined')}
          >
            {t('consent.decline')}
          </button>
        </div>
      </div>
    </div>
  )
}
